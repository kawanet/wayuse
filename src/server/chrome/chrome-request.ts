import type {WayuseClient} from "wayuse"
import {HttpError} from "../http-error.ts"
import {type Modifier, parseCombo} from "../input/combo.ts"
import {checkSlotSize} from "../slot/slot-size.ts"
import {checkInteger} from "../utils/check-integer.ts"
import type {RulesOf} from "../utils/check-params.ts"
import {checkSelector} from "./selector.ts"

type Config = WayuseClient.Config

/** What a request waits for. The first of the events ends it, and so does the time. */
export interface Wait {
    /** Names of lifecycle events. */
    events: string[]
    msec?: number
}

// A heavy page takes longer than an event has, but seldom more than a minute.
const MAX_WAIT = 60000

/** An open request as it is given, with the device that it names. */
export type OpenRequest = Omit<WayuseClient.ChromeOpenRequest, "wait" | "device"> & {wait?: Wait, device?: WayuseClient.ChromeDeviceConfig}

/** What POST /app/chrome/tab/ and the WebSocket there both take. */
export const OPEN_PARAMS = {
    url: true,
    slot: false,
    context: false,
    tab: false,
    device: false,
    replace: false,
    width: false,
    height: false,
} as const satisfies RulesOf<Omit<WayuseClient.ChromeOpenRequest, "wait">>

const PROTOCOLS = ["http:", "https:", "about:"]
const CONTEXTS = ["default", "temporary"]

const TARGET_ID = /^[0-9A-F]{32}$/

/** A tab's id is CDP's targetId, and nothing of another shape is sent to Chrome. */
export const checkTabId = (id: string): string => {
    if (!TARGET_ID.test(id)) throw new HttpError(400, `Invalid tab: ${id}`)
    return id
}

/** The name for a tab to show. The "@" tells it from an id. */
export const checkTabName = (tab: unknown): string | undefined => {
    if (tab == null) return
    if (typeof tab !== "string" || !/^@[\w.:+-]+$/.test(tab)) throw new HttpError(400, `Invalid tab: ${JSON.stringify(tab)}`)
    return tab
}

// setTimeout takes no more.
const MAX_TIME = 2 ** 31 - 1

/** The milliseconds a WebSocket lasts at the longest. */
export const checkMaxTime = (maxTime: unknown): number | undefined => (maxTime == null ? undefined : checkInteger("maxTime", maxTime, 1, MAX_TIME))

// Digits are milliseconds. The name of a lifecycle event goes to CDP as it is, so only its shape is checked.
const eventOrTime = (wait: unknown): string | number => {
    if (typeof wait === "number") return checkInteger("wait", wait, 0, MAX_WAIT)
    if (typeof wait !== "string" || !/^\w+$/.test(wait)) throw new HttpError(400, `Invalid wait: ${JSON.stringify(wait)}`)
    return /^\d+$/.test(wait) ? checkInteger("wait", Number(wait), 0, MAX_WAIT) : wait
}

/** Checks one event or time, or a list of them. */
export const checkWait = (wait: unknown): Wait | undefined => {
    const all = [wait].flat().filter(value => value != null).map(eventOrTime)
    if (!all.length) return undefined
    const times = all.filter(value => typeof value === "number")
    return {
        events: all.filter(value => typeof value === "string"),
        ...(times.length && {msec: Math.min(...times)}),
    }
}

const deviceOf = (name: unknown, config: Config): WayuseClient.ChromeDeviceConfig | undefined => {
    if (name == null) return
    const devices = config.apps.chrome?.devices
    if (typeof name !== "string" || !devices || !Object.hasOwn(devices, name)) throw new HttpError(400, `Unknown device: ${name}`)
    return devices[name]
}

/**
 * Checks the body of POST /app/chrome/tab/. An item left out stays out: a new window has a default for it, and a tab that is there keeps its own.
 */
export const resolveOpenRequest = (body: unknown, config: Config): OpenRequest => {
    const {url, slot, width, height, context, replace, tab, device: deviceName, wait} = (body ?? {}) as Partial<Record<keyof OpenRequest, unknown>>

    if (typeof url !== "string" || !PROTOCOLS.includes(URL.parse(url)?.protocol ?? "")) throw new HttpError(400, `Invalid url: ${JSON.stringify(url)}`)
    if (context != null && !CONTEXTS.includes(context as string)) throw new HttpError(400, `Invalid context: ${JSON.stringify(context)}`)

    if (replace != null && typeof replace !== "boolean") throw new HttpError(400, `Invalid replace: ${JSON.stringify(replace)}`)
    if (replace && (width != null || height != null)) throw new HttpError(400, "replace fills the screen, so it takes no width or height")

    // The outputs are spaced so that a window up to the largest would not reach the next. An image with Chrome has a screen.
    const size = width == null && height == null ? undefined : checkSlotSize(config.screen!, width, height)
    if (slot != null && typeof slot !== "string") throw new HttpError(400, `Invalid slot: ${JSON.stringify(slot)}`)

    const name = checkTabName(tab)
    const device = deviceOf(deviceName, config)
    // A window without a size of its own has the device's, which may be narrower than a screen can be.
    const {width: deviceWidth, height: deviceHeight} = replace || !device ? {} : device

    return {
        url,
        ...(slot != null && {slot}),
        ...(size ?? (deviceWidth != null && {width: deviceWidth, height: deviceHeight})),
        ...(context != null && {context: context as OpenRequest["context"]}),
        ...(replace != null && {replace}),
        ...(name != null && {tab: name}),
        ...(device && {device}),
        ...(wait != null && {wait: checkWait(wait)}),
    }
}

// X11's button4 and up are the wheel, which CDP's back and forward are not, so only three are taken.
const BUTTONS: Record<string, {button: string, buttons: number}> = {
    button1: {button: "left", buttons: 1},
    button2: {button: "middle", buttons: 4},
    button3: {button: "right", buttons: 2},
}

// The bits of CDP's Input.dispatchMouseEvent. mod4 is Meta.
const MODIFIER_BITS: Record<Modifier, number> = {mod1: 1, ctrl: 2, mod4: 4, shift: 8}

export interface Point {
    x: number
    y: number
}

export interface ClickRequest {
    /** A point, or a selector of the element that gives one. */
    at: Point | string
    button: string
    buttons: number
    modifiers: number
    wait?: Wait
}

// Any point that getBoundingClientRect() may give: a fraction, or a negative one above the screen.
const pointOf = (x: unknown, y: unknown): Point => {
    if (!Number.isFinite(x)) throw new HttpError(400, `Invalid x: ${JSON.stringify(x)}`)
    if (!Number.isFinite(y)) throw new HttpError(400, `Invalid y: ${JSON.stringify(y)}`)
    return {x: x as number, y: y as number}
}

/**
 * Checks the body of POST /app/chrome/tab/:id/click, and turns bindsym's notation into what CDP takes.
 */
export const resolveClickRequest = (body: unknown): ClickRequest => {
    const {x, y, selector, button = "button1", wait} = (body ?? {}) as Record<string, unknown>
    if (selector != null && (x != null || y != null)) throw new HttpError(400, "Specify x and y, or selector")
    const at = checkSelector(selector) ?? pointOf(x, y)
    if (typeof button !== "string") throw new HttpError(400, `Invalid button: ${JSON.stringify(button)}`)

    const {modifiers, key} = parseCombo(button)
    const found = BUTTONS[key.toLowerCase()]
    if (!found) throw new HttpError(400, `Invalid button: ${button}`)

    return {at, ...found, modifiers: modifiers.reduce((bits, modifier) => bits | MODIFIER_BITS[modifier], 0), ...(wait != null && {wait: checkWait(wait)})}
}
