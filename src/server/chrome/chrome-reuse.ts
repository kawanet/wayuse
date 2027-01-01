import {HttpError} from "../http-error.ts"
import {clearSlot} from "../slot/slot.ts"
import {swayCommand} from "../sway/swaymsg.ts"
import {withTimeout} from "../utils/with-timeout.ts"
import {FILL, NAVIGATE_TIMEOUT, type UseTab} from "./chrome-open.ts"
import type {OpenRequest} from "./chrome-request.ts"
import {type ChromeDeps, findChromeTab} from "./chrome-tab.ts"
import {firstOf} from "./chrome-wait.ts"
import {setDevice} from "./device.ts"
import type {OpenedTab} from "./opened-tabs.ts"
import {watchLifecycle} from "./page-lifecycle.ts"

/**
 * Navigates a tab that is open already, and returns its id. What the request leaves out stays as it is.
 */
export const reuseChromeTab = async (deps: ChromeDeps, request: OpenRequest, tab: OpenedTab, use?: UseTab): Promise<string> => {
    const {url, slot, context, replace, width, height, device, wait} = request
    const {exec, chrome, locks, log} = deps
    const {targetId, name} = tab

    const {sway, target, document, window: {windowId}} = await findChromeTab(deps, targetId)
    if (!sway) throw new HttpError(409, `${name} has left its window`)
    if (slot != null && slot !== sway.output) throw new HttpError(400, `${name} is on ${sway.output}, not on ${slot}`)
    if (context != null && context !== target.context) throw new HttpError(400, `${name} has the ${target.context} context, not ${context}`)

    const page = await chrome.attach(targetId)

    const prepare = async () => {
        // A page that has crashed, runs on or shows an alert answers nothing below. An empty one in its place does.
        if (!document) await page.send("Page.navigate", {url: "about:blank"}, page.sessionId)
        if (device) await setDevice(chrome, tab, device)

        // Chrome tells of a dialog only once the domain is enabled, and the navigation waits for its answer.
        await page.send("Page.enable", {}, page.sessionId)
        page.on("Page.javascriptDialogOpening", ({type}) => {
            if (type === "beforeunload") page.send("Page.handleJavaScriptDialog", {accept: true}, page.sessionId).catch(error => log(`${targetId} ${error}`))
        })
        return wait?.events.length ? watchLifecycle(page, page.sessionId) : undefined
    }

    try {
        const {navigated, loaded} = await locks.withSlot(sway.output, async () => {
            use?.(tab)
            const cdp = await chrome.connect()
            if (replace) await clearSlot(deps, sway.output, sway.id)
            // A window under another, or a tab behind another, would not be seen.
            await locks.withSeat(() => swayCommand(exec, `[con_id=${sway.id}] ${replace ? `${FILL}, ` : ""}focus`))
            await cdp.send("Target.activateTarget", {targetId})
            if (width != null) await cdp.send("Browser.setContentsSize", {windowId, width, height})
            // The others of this screen wait for it, so it must end.
            const lifecycle = await withTimeout(prepare(), NAVIGATE_TIMEOUT, `${name} does not answer`)
            log(`${sway.output} reuse ${sway.id} ${name} ${url}`)
            const navigated = page.send("Page.navigate", {url}, page.sessionId)
            navigated.catch(() => undefined)
            const loaded = lifecycle?.loaded(wait!)
            loaded?.catch(() => undefined)
            return {navigated, loaded}
        })

        const failed = new Promise<never>((_, reject) => loaded?.catch(reject))
        failed.catch(() => undefined)
        const {loaderId} = await Promise.race([withTimeout(navigated, NAVIGATE_TIMEOUT, `Navigation timed out: ${url}`), failed])
        // A URL that differs in its "#" alone loads nothing, and has no event to wait for.
        await firstOf(loaderId ? loaded : undefined, wait?.msec)
        return targetId
    } finally {
        page.close()
    }
}
