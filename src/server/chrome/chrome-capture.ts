import {HttpError} from "../http-error.ts"
import {withTimeout} from "../utils/with-timeout.ts"
import {type ChromeDeps, getTabState} from "./chrome-tab.ts"
import {slimHtml} from "./html-slim.ts"
import {findNode, readRect} from "./selector.ts"
import type {TabSession} from "./tab-session.ts"
import {clipElement, clipPage, type HeightRange, type PageClip, readLayout, restorePage} from "./viewport.ts"

// A frozen page answers neither a capture nor anything else, even in a front tab.
const CAPTURE_TIMEOUT = 10000

/**
 * The tab's DOM as it is now, or an element of it, as lightened HTML. Read from CDP's DOM, so a page whose script has stopped still answers.
 */
export const captureChromeHtml = ({chrome, withTab}: Pick<ChromeDeps, "chrome" | "withTab">, targetId: string, selector?: string): Promise<string> => withTab(targetId, () => chrome.withSession(targetId, async tab => {
    // A crashed tab has no DOM to give. A tab behind another has, so that one is not refused.
    const {crashed} = await getTabState(tab)
    if (crashed) throw new HttpError(409, `Tab is crashed: ${targetId}`)

    const {sessionId} = tab
    const read = async (): Promise<string> => {
        const {root} = await tab.send<{root: {nodeId: number}}>("DOM.getDocument", {depth: 0}, sessionId)
        const nodeId = selector ? await findNode(tab, sessionId, root.nodeId, selector) : root.nodeId
        const {outerHTML} = await tab.send<{outerHTML: string}>("DOM.getOuterHTML", {nodeId}, sessionId)
        return outerHTML
    }
    try {
        return slimHtml(await withTimeout(read(), CAPTURE_TIMEOUT, `Capture timed out: ${targetId}`))
    } finally {
        // Chrome would go on telling the session of each change to the DOM.
        void tab.send("DOM.disable", {}, sessionId).catch(() => undefined)
    }
}))

// A crashed tab never answers, and a tab behind another has stopped painting and would give an old picture.
const checkShown = async (tab: TabSession): Promise<void> => {
    const {targetId} = tab
    const {crashed, document} = await getTabState(tab)
    if (crashed) throw new HttpError(409, `Tab is crashed: ${targetId}`)
    if (document?.visibilityState !== "visible") throw new HttpError(409, `Tab is ${document?.visibilityState}: ${targetId}`)
}

/** The part of the page to capture. Without either, what the tab shows. */
export interface CaptureArea {
    /** From where the page is scrolled to. */
    height?: HeightRange
    /** The first element that matches. */
    selector?: string
}

/**
 * A JPEG of what the tab shows, taken by CDP: the page alone, without Chrome's own tabs and address bar. An area takes more or less of the page than the tab shows.
 */
export const captureChromeTab = ({chrome, opened, withTab}: Pick<ChromeDeps, "chrome" | "opened" | "withTab">, targetId: string, {height, selector}: CaptureArea = {}): Promise<Buffer> => withTab(targetId, () => chrome.withSession(targetId, async tab => {
    await checkShown(tab)

    const {sessionId} = tab
    const viewport = opened.get(targetId)?.viewport
    const inTime = <T>(promise: Promise<T>) => withTimeout(promise, CAPTURE_TIMEOUT, `Capture timed out: ${targetId}`)
    const shoot = async (area?: PageClip) => {
        const {data} = await inTime(tab.send("Page.captureScreenshot", {format: "jpeg", quality: 85, ...area}, sessionId))
        return Buffer.from(data, "base64")
    }
    if (!height && !selector) return shoot()

    const page = await inTime(readLayout(tab, sessionId))
    const area = selector ? clipElement(page, await inTime(readRect(tab, sessionId, selector)), viewport) : clipPage(page, height!, viewport)
    if (!area) throw new HttpError(409, `Element is not shown: ${selector}`)
    if (!area.captureBeyondViewport) return shoot(area)
    try {
        return await shoot(area)
    } finally {
        // The tab may have closed meanwhile.
        await inTime(restorePage(tab, sessionId, page)).catch(() => undefined)
    }
}))
