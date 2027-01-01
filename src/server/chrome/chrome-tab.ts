import type {WayuseClient} from "wayuse"
import type {ServerDeps} from "../deps.ts"
import {HttpError} from "../http-error.ts"
import {getSwayWindows} from "../sway/swaymsg.ts"
import {isoDateOf} from "../utils/iso-date.ts"
import {withTimeout} from "../utils/with-timeout.ts"
import type {TabSession} from "./tab-session.ts"

type Tab = WayuseClient.ChromeTab
/** What it takes to open, to find and to close a window of Chrome. */
export type ChromeDeps = Pick<ServerDeps, "exec" | "runtimeDir" | "chrome" | "locks" | "contexts" | "opened" | "viewports" | "holdStops" | "names" | "withTab" | "log">

type TabState = Pick<Tab, "crashed" | "document">

// A frozen page never answers Runtime.evaluate.
const EVALUATE_TIMEOUT = 2000

/**
 * The sway mark of a window this server opened. On Wayland CDP cannot tell where a window is, so the mark carries CDP's windowId.
 */
export const chromeWindowMark = (windowId: number): string => `chrome-window-${windowId}`

/**
 * Whether the tab's renderer has crashed, and otherwise the state of its document.
 */
export const getTabState = async (tab: TabSession): Promise<TabState> => {
    const {sessionId, targetId} = tab
    // A crashed tab sends Inspector.targetCrashed ahead of the answer to Inspector.enable, each time it is enabled, so the answer settles it.
    let crashed = false
    const off = tab.on("Inspector.targetCrashed", (_, from) => {
        if (from === sessionId) crashed = true
    })
    await tab.send("Inspector.enable", {}, sessionId).finally(off)
    if (crashed) return {crashed: true}

    const expression = "({visibilityState: document.visibilityState, readyState: document.readyState})"
    const evaluate = tab.send("Runtime.evaluate", {expression, returnByValue: true}, sessionId)
    const {result} = await withTimeout(evaluate, EVALUATE_TIMEOUT, `Runtime.evaluate timed out: ${targetId}`)
    return {document: result.value}
}

/** Without readState a tab has neither crashed nor document, and its page is not waited for. */
export interface FindOptions {
    readState?: boolean
}

export const getChromeTabs = async ({exec, chrome, contexts, opened, names, log}: ChromeDeps, only?: string, {readState = true}: FindOptions = {}): Promise<Tab[]> => {
    const windows = await getSwayWindows(exec)
    const cdp = await chrome.connect()
    // Taken ahead of the list, which may miss a tab that opens meanwhile.
    const known = [...opened.keys()]
    const targets = async () => (await cdp.send<{targetInfos: {targetId: string, type: string, url: string, title: string, browserContextId: string}[]}>("Target.getTargets")).targetInfos
    const targetInfos = await targets()
    const kindOf = await contexts.kindOf(cdp)

    const marked = new Map<string, Tab["sway"]>()
    windows.forEach((list, output) => list.forEach(w => w.marks.forEach(mark => marked.set(mark, {id: w.id, output}))))

    const pages = targetInfos.filter(t => t.type === "page")
    const ids = new Set(pages.map(t => t.targetId))
    known.filter(id => !ids.has(id)).forEach(id => opened.delete(id))

    // The other tabs are not asked, so a closing or a frozen one does not fail or delay an operation on one tab.
    const asked = only == null ? pages : pages.filter(t => t.targetId === only)

    const answers = await Promise.allSettled(asked.map(async ({targetId, type, url, title, browserContextId}): Promise<Tab> => {
        const {windowId, bounds} = await cdp.send("Browser.getWindowForTarget", {targetId})
        const {width, height, windowState} = bounds
        // A frozen tab is listed with neither crashed nor document, rather than failing the whole list.
        const state: TabState = !readState ? {} : await chrome.withSession(targetId, getTabState).catch(error => {
            log(`${targetId} ${error}`)
            return {}
        })
        const openedAt = opened.get(targetId)
        return {
            id: targetId,
            name: names.nameOf(targetId),
            openedAt: openedAt == null ? undefined : isoDateOf(openedAt),
            target: {type, url, title, context: kindOf(browserContextId)},
            window: {windowId, bounds: {width, height, windowState}},
            crashed: state.crashed,
            document: state.document,
            sway: marked.get(chromeWindowMark(windowId)),
        }
    }))

    // A tab may close while it is asked, and then it is left out whatever it has answered.
    const open = new Set((await targets()).map(t => t.targetId))
    return answers.flatMap((answer, i) => {
        if (!open.has(asked[i]!.targetId)) return []
        if (answer.status === "rejected") throw answer.reason
        return [answer.value]
    })
}

export const findChromeTab = async (deps: ChromeDeps, id: string, options?: FindOptions): Promise<Tab> => {
    const [tab] = await getChromeTabs(deps, id, options)
    if (!tab) throw new HttpError(404, `Tab not found: ${id}`)
    return tab
}
