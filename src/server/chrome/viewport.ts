import type {WayuseClient} from "wayuse"
import {HttpError} from "../http-error.ts"
import {checkInteger} from "../utils/check-integer.ts"
import type {CDP} from "./cdp.ts"
import type {Rect} from "./selector.ts"

// The longest side Safari shows of a picture, in device pixels.
const MAX_SIDE = 16384

// The shorter side of the first iPhone, in CSS pixels.
const MIN_SIDE = 320

const MAX_SCALE = 4

// Narrower than the smallest iPad is a phone.
const TABLET_WIDTH = 744

/** The page's size in CSS pixels, and its devicePixelRatio. */
export interface Viewport extends Required<WayuseClient.ChromeViewport> {
    /** The page is laid out as on a phone. */
    mobile: boolean
}

/** The heights a capture may have, in CSS pixels. Between the two, the page's own is taken. */
export interface HeightRange {
    minHeight: number
    maxHeight: number
}

export const checkViewport = (viewport: unknown): Viewport | undefined => {
    if (viewport == null) return
    const {width, height, scale = 1} = viewport as Partial<Record<keyof WayuseClient.ChromeViewport, unknown>>
    if (typeof scale !== "number" || !(scale >= 1 && scale <= MAX_SCALE)) throw new HttpError(400, `Invalid scale: ${JSON.stringify(scale)} (1 to ${MAX_SCALE})`)

    const max = Math.floor(MAX_SIDE / scale)
    const size = {width: checkInteger("width", width, MIN_SIDE, max), height: checkInteger("height", height, MIN_SIDE, max)}
    return {...size, scale, mobile: size.width < TABLET_WIDTH}
}

/** Checks the height of a capture: "960", or a range such as "960-1920". An end left out is open. */
export const checkHeight = (height: string | undefined): HeightRange | undefined => {
    if (height == null) return
    const [, from, dash, to] = /^(\d*)(-?)(\d*)$/.exec(height) ?? []
    if (!from && !dash) throw new HttpError(400, `Invalid height: ${JSON.stringify(height)}`)

    const minHeight = checkInteger("height", Number(from || MIN_SIDE), MIN_SIDE, MAX_SIDE)
    return {minHeight, maxHeight: dash ? checkInteger("height", Number(to || MAX_SIDE), minHeight, MAX_SIDE) : minHeight}
}

/** Lays the page out at the size, for as long as the session lasts. */
export const setViewport = (cdp: CDP, sessionId: string, {width, height, scale, mobile}: Viewport): Promise<unknown> =>
    cdp.send("Emulation.setDeviceMetricsOverride", {width, height, deviceScaleFactor: scale, mobile}, sessionId)

/** The part of a page that is shown, how tall it is and where it is scrolled to, in its own pixels. */
export interface PageLayout {
    left: number
    top: number
    /** A phone can move over an enlarged page without a scroll of it, so these may differ from left and top. */
    scrollX: number
    scrollY: number
    width: number
    height: number
    pageHeight: number
    devicePixelRatio: number
    /** The zoom of the browser, as by Ctrl and +. */
    zoom: number
    /** How far a phone shrinks the page to its width, or a pinch enlarges it. */
    pinch: number
}

export const readLayout = async (cdp: CDP, sessionId: string): Promise<PageLayout> => {
    const [{cssVisualViewport, cssContentSize}, {result}] = await Promise.all([
        cdp.send("Page.getLayoutMetrics", {}, sessionId),
        cdp.send("Runtime.evaluate", {expression: "({width: innerWidth, height: innerHeight, scrollX, scrollY, devicePixelRatio})", returnByValue: true}, sessionId),
    ])
    const {pageX, pageY, scale, zoom = 1} = cssVisualViewport
    return {...result.value, left: pageX, top: pageY, pageHeight: cssContentSize.height, zoom, pinch: scale}
}

// Chrome shows the scroll bars again only as something lays the page out.
const LAY_OUT = "{const style = new CSSStyleSheet(); style.replaceSync(':root {overflow: hidden !important}'); document.adoptedStyleSheets.push(style); document.documentElement.offsetWidth; document.adoptedStyleSheets.pop()}"

/** Brings back what a capture beyond the viewport has changed: the scroll bars and the scroll position. */
export const restorePage = (cdp: CDP, sessionId: string, {scrollX, scrollY}: PageLayout): Promise<unknown> =>
    cdp.send("Runtime.evaluate", {expression: `${LAY_OUT} scrollTo({left: ${scrollX}, top: ${scrollY}, behavior: "instant"})`}, sessionId)

type Shown = Pick<Viewport, "width" | "height">

// The inner size of a held page may be of more than it shows.
const shownOf = ({width, height, zoom}: PageLayout, viewport?: Shown): Shown => viewport ?? {width: Math.round(width * zoom), height: Math.round(height * zoom)}

/** What Page.captureScreenshot takes for a part of the page. */
export interface PageClip {
    clip: Rect & {scale: number}
    captureBeyondViewport: boolean
}

/** The parameters of a capture from where the page is scrolled to, as tall as the range has for the rest of the page. */
export const clipPage = (page: PageLayout, {minHeight, maxHeight}: HeightRange, viewport?: Shown): PageClip => {
    const {left, top, pageHeight, devicePixelRatio, zoom, pinch} = page
    const shown = shownOf(page, viewport)
    const max = Math.floor(MAX_SIDE * zoom / devicePixelRatio)
    const min = checkInteger("height", minHeight, MIN_SIDE, max)
    const height = Math.min(maxHeight, max, Math.max(min, Math.ceil((pageHeight - top) * zoom * pinch)))

    return {
        clip: {x: left * zoom, y: top * zoom, width: shown.width / pinch, height: height / pinch, scale: pinch},
        // Chrome resizes the page for a moment for it.
        captureBeyondViewport: height > shown.height,
    }
}

/** The parameters of a capture of an element, on the screen or not. Nothing for one that has no size, or that is left of the page or above it. */
export const clipElement = (page: PageLayout, {x, y, width, height}: Rect, viewport?: Shown): PageClip | undefined => {
    const {left, top, scrollX, scrollY, devicePixelRatio, zoom, pinch} = page
    const shown = shownOf(page, viewport)
    const max = Math.floor(MAX_SIDE * zoom / devicePixelRatio) / pinch

    // Chrome paints a box from a whole pixel to a whole pixel too.
    const from = {x: Math.max(0, Math.round((scrollX + x) * zoom)), y: Math.max(0, Math.round((scrollY + y) * zoom))}
    const to = {x: Math.round((scrollX + x + width) * zoom), y: Math.round((scrollY + y + height) * zoom)}
    if (to.x <= from.x || to.y <= from.y) return

    return {
        clip: {...from, width: Math.min(max, to.x - from.x), height: Math.min(max, to.y - from.y), scale: pinch},
        captureBeyondViewport: from.x < left * zoom || from.y < top * zoom || to.x > left * zoom + shown.width / pinch || to.y > top * zoom + shown.height / pinch,
    }
}
