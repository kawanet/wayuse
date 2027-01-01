import {randomUUID} from "node:crypto"
import {CASCADE_COUNT, CASCADE_STEP} from "../../screen/cascade.ts"
import type {ServerDeps} from "../deps.ts"
import {HttpError} from "../http-error.ts"
import {clearSlot, getSlot} from "../slot/slot.ts"
import {getSwayOutputs, getSwayWindows, swayCommand} from "../sway/swaymsg.ts"
import {waitFor} from "../utils/wait-for.ts"
import {withTimeout} from "../utils/with-timeout.ts"
import type {OpenRequest} from "./chrome-request.ts"
import {type ChromeDeps, chromeWindowMark} from "./chrome-tab.ts"
import {firstOf} from "./chrome-wait.ts"
import {setDevice} from "./device.ts"
import type {OpenedTab} from "./opened-tabs.ts"
import {watchLifecycle} from "./page-lifecycle.ts"
import type {TabSession} from "./tab-session.ts"

// A server that holds back its answer would otherwise hold the request open. The same as the time an event has.
export const NAVIGATE_TIMEOUT = 10000

// A Chrome that does not even close a tab is not waited for: the failure of the open is what the caller is told.
const CLOSE_TIMEOUT = 2000

/** Called before anything changes, without a tab that is still to open, and with the tab ahead of the navigation. What it throws ends the open. */
export type UseTab = (tab?: OpenedTab) => void

/** Where the next window goes on a slot that already has `count` of them. */
export const cascadeOffset = (count: number): number => count % CASCADE_COUNT * CASCADE_STEP

// sway has no maximize, and fullscreen would hide Chrome's tabs and address bar.
export const FILL = "resize set width 100 ppt height 100 ppt, move position 0 0"

// Runs in the slot's queue before the window exists, and returns the sway commands that place it.
export const prepareSlot = async (deps: Pick<ServerDeps, "exec" | "runtimeDir" | "log">, slot: string, {width, replace}: OpenRequest): Promise<string> => {
    if (replace) await clearSlot(deps, slot)

    const [windows] = await Promise.all([getSwayWindows(deps.exec), getSlot(deps, slot)])
    const count = windows.get(slot)?.length ?? 0
    // Without a size, Chrome takes that of its last window, which may be larger than an empty screen.
    if (!count && width == null) return FILL
    const offset = cascadeOffset(count)
    return `move position ${offset} ${offset}`
}

/**
 * Opens a new Chrome window on the slot and navigates it, and returns the id of its tab. With request.wait it returns after the first of the events, or after the time from when the page has begun to come.
 */
export const openChromeTab = async (deps: ChromeDeps, request: OpenRequest, use?: UseTab): Promise<string> => {
    const {url, width, height, device, wait} = request
    const {exec, chrome, opened, contexts, locks, log} = deps
    // A definite one: the first, not wherever sway's focus happens to be.
    const slot = request.slot ?? (await getSwayOutputs(exec))[0]?.name
    if (slot == null) throw new HttpError(503, "sway has no output")

    // sway tells this window from any other by a title no other has. A title set later reaches sway too late.
    const title = `wayuse-${randomUUID()}`
    const findWindow = async () => [...(await getSwayWindows(exec))].map(([output, list]) => ({output, w: list.find(w => w.name.startsWith(title))})).find(v => v.w)

    // The slot's queue is held only until the navigation starts, so a slow URL does not hold back what comes next.
    const {cdp, tab, targetId, browserContextId, navigated, loaded} = await locks.withSlot(slot, async () => {
        // The caller may have left while this waited for its turn.
        use?.()
        const placement = await prepareSlot(deps, slot, request)
        const cdp = await chrome.connect()
        let browserContextId: string | undefined
        let added: OpenedTab | undefined
        let targetId: string | undefined
        let tab: TabSession | undefined
        try {
            await contexts.sweep(cdp)
            if (request.context === "temporary") browserContextId = await contexts.create(cdp)

            // A new window appears on the focused output and takes the focus, so the seat is held until it is in place.
            await locks.withSeat(async () => {
                await swayCommand(exec, `focus output ${slot}`)

                added = await opened.add(async () => (await cdp.send("Target.createTarget", {url: `data:text/html,<title>${title}</title>`, newWindow: true, browserContextId})).targetId)
                targetId = added.targetId
                if (browserContextId) contexts.opened(browserContextId)
                const [{windowId}, found] = await Promise.all([
                    cdp.send("Browser.getWindowForTarget", {targetId}),
                    waitFor(findWindow, `Chrome window not found: ${targetId}`),
                ])

                // Moved even when it is already there: the placement applies on the output it is moved to.
                await swayCommand(exec, `[con_id=${found.w!.id}] mark --add ${chromeWindowMark(windowId)}, move container to output ${slot}, ${placement}`)
                // The size is the page's, and Chrome alone knows what its tabs and address bar add to it.
                if (width != null) await cdp.send("Browser.setContentsSize", {windowId, width, height})
                log(`${slot} open ${found.w!.id} ${url} appeared on ${found.output}`)
            })

            tab = await chrome.attach(targetId!)
            use?.(added!)
            // Ahead of the navigation, so the first request has it too.
            if (device) await setDevice(chrome, added!, device)
            const lifecycle = wait?.events.length ? await watchLifecycle(tab, tab.sessionId) : undefined
            const navigated = tab.send("Page.navigate", {url}, tab.sessionId).catch(error => log(`${slot} ${error}`))

            // Asked for as the navigation starts, so its time limit also covers a server that holds back its answer.
            const loaded = lifecycle?.loaded(wait!)
            loaded?.catch(() => undefined)
            return {cdp, tab, targetId: targetId!, browserContextId, navigated, loaded}
        } catch (error) {
            tab?.close()
            // A half-opened window or context must not stay behind.
            if (targetId) await cdp.send("Target.closeTarget", {targetId}).catch(e => log(`${slot} ${e}`))
            if (browserContextId) await contexts.dispose(cdp, browserContextId)
            throw error
        }
    })

    try {
        // From here another request may close the window, and then there is nothing left to wait for.
        let closed = false
        tab.on("Target.detachedFromTarget", params => {
            closed ||= params.sessionId === tab.sessionId
        })

        // The steps before the event end with its failure, at the time limit or as the tab closes. Without --wait this never settles.
        const failed = new Promise<never>((_, reject) => loaded?.catch(reject))
        failed.catch(() => undefined)
        await Promise.race([withTimeout(navigated, NAVIGATE_TIMEOUT, `Navigation timed out: ${url}`), failed])

        // The first page must not be reachable by the back button, and the history can be cut only once the URL is in it.
        const committed = async () => closed || ((await tab.send("Page.getNavigationHistory", {}, tab.sessionId).catch(() => undefined))?.entries.length ?? 0) > 1
        const reset = waitFor(committed, `History not committed: ${url}`).then(() => closed || tab.send("Page.resetNavigationHistory", {}, tab.sessionId)).catch(error => log(`${slot} ${error}`))
        await Promise.race([reset, failed])
        if (closed) return targetId
        await firstOf(loaded, wait?.msec)

        // The answer should not carry the temporary title. A slow page is not waited for longer than asked.
        await waitFor(async () => !(await findWindow()), `Title not changed: ${url}`).catch(error => log(`${slot} ${error}`))
        return targetId
    } catch (error) {
        // A window still under its first title never began to load. No caller knows its id, so it would stay behind for good.
        const discard = async () => {
            if (!(await findWindow())) return
            log(`${slot} discard ${targetId} ${url}`)
            await cdp.send("Target.closeTarget", {targetId})
            if (browserContextId) await contexts.dispose(cdp, browserContextId)
        }
        await withTimeout(discard(), CLOSE_TIMEOUT, `Tab not discarded: ${targetId}`).catch(e => log(`${slot} ${e}`))
        throw error
    } finally {
        tab.close()
    }
}
