import {HttpError} from "../http-error.ts"
import {withTimeout} from "../utils/with-timeout.ts"
import {type CDP, checkTarget, withCDP} from "./cdp.ts"
import type {ClickRequest, Point} from "./chrome-request.ts"
import {type Rect, readRect} from "./selector.ts"

// The pause between move, press and release: the default of xdotool's --delay.
const CLICK_DELAY = 12

// A frozen page never answers Input.dispatchMouseEvent.
const INPUT_TIMEOUT = 10000

const SLEEP = (msec: number) => new Promise(resolve => setTimeout(resolve, msec))

// What the screen shows of the page, without the scroll bars. A phone may show it from further on than it is scrolled to, and a click is counted from there.
const VIEW = "({visibilityState: document.visibilityState, left: visualViewport.offsetLeft, top: visualViewport.offsetTop, width: visualViewport.width, height: visualViewport.height, innerWidth, innerHeight})"

/** The middle of the part of an element from 0 to max. Without such a part it is the element's own middle, which is not from 0 to max either. */
const middleOf = (start: number, size: number, max: number): number => {
    const from = Math.max(0, start)
    const to = Math.min(max, start + size)
    return from < to ? (from + to) / 2 : start + size / 2
}

// Chrome answers a click out of view as any other, though it reaches no element.
const checkPoint = ({x, y}: Point, view: Rect): Point => {
    if (x < view.x || y < view.y || x >= view.x + view.width || y >= view.y + view.height) throw new HttpError(400, `Out of view: ${x},${y} (${Math.round(view.width)}x${Math.round(view.height)})`)
    return {x, y}
}

/** The point to click. An element gives one that the screen shows. A point may be on a scroll bar, or beyond what a phone shows of the page. */
const locate = async (cdp: CDP, sessionId: string, targetId: string, at: ClickRequest["at"]): Promise<Point> => {
    const {result} = await cdp.send("Runtime.evaluate", {expression: VIEW, returnByValue: true}, sessionId)
    const {visibilityState, left, top, width, height, innerWidth, innerHeight} = result.value
    if (visibilityState !== "visible") throw new HttpError(409, `Tab is ${visibilityState}: ${targetId}`)

    if (typeof at !== "string") return checkPoint(at, {x: -left, y: -top, width: innerWidth, height: innerHeight})

    const rect = await readRect(cdp, sessionId, at)
    return checkPoint({x: middleOf(rect.x - left, rect.width, width), y: middleOf(rect.y - top, rect.height, height)}, {x: 0, y: 0, width, height})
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
