import {HttpError} from "../http-error.ts"
import {withTimeout} from "../utils/with-timeout.ts"
import {type CDP, checkTarget, withCDP} from "./cdp.ts"
import type {ClickRequest, Point} from "./chrome-request.ts"
import {readRect} from "./selector.ts"

// The pause between move, press and release: the default of xdotool's --delay.
const CLICK_DELAY = 12

// A frozen page never answers Input.dispatchMouseEvent.
const INPUT_TIMEOUT = 10000

const SLEEP = (msec: number) => new Promise(resolve => setTimeout(resolve, msec))

// A phone may show an enlarged page from further on than it is scrolled to, and a click is counted from there.
// The shown size is without the scroll bars, and has all of an enlarged page that a click can reach.
const VIEW = `(({offsetLeft, offsetTop, width, height, scale}) => ({
    visibilityState: document.visibilityState,
    left: offsetLeft,
    top: offsetTop,
    inner: {width: innerWidth, height: innerHeight},
    shown: {width: Math.round(width * Math.max(1, scale)), height: Math.round(height * Math.max(1, scale))},
}))(visualViewport)`

/** The middle of the part of an element from 0 to max. Without such a part it is the element's own middle, which is not from 0 to max either. */
const middleOf = (start: number, size: number, max: number): number => {
    const from = Math.max(0, start)
    const to = Math.min(max, start + size)
    return from < to ? (from + to) / 2 : start + size / 2
}

// The point to click. Chrome answers a click off the screen as any other, though it reaches no element.
const locate = async (cdp: CDP, sessionId: string, targetId: string, at: ClickRequest["at"]): Promise<Point> => {
    const {result} = await cdp.send("Runtime.evaluate", {expression: VIEW, returnByValue: true}, sessionId)
    const {visibilityState, left, top, inner, shown} = result.value
    if (visibilityState !== "visible") throw new HttpError(409, `Tab is ${visibilityState}: ${targetId}`)

    const {width, height} = typeof at === "string" ? shown : inner
    if (typeof at === "string") {
        const rect = await readRect(cdp, sessionId, at)
        at = {x: middleOf(rect.x, rect.width, width) - left, y: middleOf(rect.y, rect.height, height) - top}
    }
    const {x, y} = at
    if (x + left < 0 || y + top < 0 || x + left >= width || y + top >= height) throw new HttpError(400, `Out of view: ${x},${y} (${width}x${height})`)
    return {x, y}
}

/** Clicks the page of a session at a point in CSS pixels. */
export const clickPage = async (cdp: CDP, sessionId: string, targetId: string, {at, button, buttons, modifiers}: ClickRequest): Promise<void> => {
    const point = {...await locate(cdp, sessionId, targetId, at), modifiers}
    await cdp.send("Input.dispatchMouseEvent", {type: "mouseMoved", ...point}, sessionId)
    await SLEEP(CLICK_DELAY)
    await cdp.send("Input.dispatchMouseEvent", {type: "mousePressed", ...point, button, buttons, clickCount: 1}, sessionId)
    await SLEEP(CLICK_DELAY)
    await cdp.send("Input.dispatchMouseEvent", {type: "mouseReleased", ...point, button, buttons: 0, clickCount: 1}, sessionId)
}

/**
 * Clicks the tab's page. It reaches the page alone, and moves neither sway's focus nor its pointer.
 */
export const clickChromeTab = (cdpOrigin: string, targetId: string, request: ClickRequest): Promise<void> => withCDP(cdpOrigin, async cdp => {
    await checkTarget(cdp, targetId)

    const {sessionId} = await cdp.send("Target.attachToTarget", {targetId, flatten: true})
    try {
        await withTimeout(clickPage(cdp, sessionId, targetId, request), INPUT_TIMEOUT, `Click timed out: ${targetId}`)
    } finally {
        await cdp.send("Target.detachFromTarget", {sessionId})
    }
})
