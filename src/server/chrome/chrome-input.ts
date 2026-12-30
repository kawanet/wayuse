import {HttpError} from "../http-error.ts"
import {withTimeout} from "../utils/with-timeout.ts"
import {type CDP, checkTarget, withCDP} from "./cdp.ts"
import type {ClickRequest} from "./chrome-request.ts"

// The pause between move, press and release: the default of xdotool's --delay.
const CLICK_DELAY = 12

// A frozen page never answers Input.dispatchMouseEvent.
const INPUT_TIMEOUT = 10000

const SLEEP = (msec: number) => new Promise(resolve => setTimeout(resolve, msec))

// Chrome answers a click outside of the view as any other, though it reaches no element. So the page is asked first.
const checkPoint = async (cdp: CDP, sessionId: string, targetId: string, {x, y}: Pick<ClickRequest, "x" | "y">): Promise<void> => {
    const expression = `({visibilityState: document.visibilityState, size: innerWidth + "x" + innerHeight, inView: document.elementFromPoint(${x}, ${y}) != null})`
    const {result} = await cdp.send("Runtime.evaluate", {expression, returnByValue: true}, sessionId)
    const {visibilityState, size, inView} = result.value
    if (visibilityState !== "visible") throw new HttpError(409, `Tab is ${visibilityState}: ${targetId}`)
    if (!inView) throw new HttpError(400, `Out of view: ${x},${y} (${size})`)
}

/** Clicks the page of a session at a point in CSS pixels. */
export const clickPage = async (cdp: CDP, sessionId: string, targetId: string, {x, y, button, buttons, modifiers}: ClickRequest): Promise<void> => {
    await checkPoint(cdp, sessionId, targetId, {x, y})

    const point = {x, y, modifiers}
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
