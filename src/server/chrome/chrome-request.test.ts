import assert from "node:assert/strict"
import {describe, it} from "node:test"
import {resolveConfig} from "../../build/config.ts"
import {HttpError} from "../http-error.ts"
import {checkNoSize, checkTabId, checkWait, resolveClickRequest, resolveOpenRequest} from "./chrome-request.ts"

const TITLE = "server/chrome/chrome-request.test.ts"

const status = (code: number, message: RegExp) => (error: unknown): boolean => error instanceof HttpError && error.status === code && message.test(error.message)

describe(TITLE, () => {
    const config = resolveConfig({screen: {width: 1920, height: 1080}}, "wayuse.config.ts")
    const slots = ["HEADLESS-1", "HEADLESS-2"]

    it("fills in the first slot and the default context, and no size", () => {
        assert.deepEqual(resolveOpenRequest({url: "https://example.test/"}, config, slots), {
            url: "https://example.test/", slot: "HEADLESS-1", context: "default",
        })
    })

    it("keeps what is given", () => {
        const request = {url: "about:blank", slot: "HEADLESS-2", width: 1024, height: 768, context: "temporary"}
        assert.deepEqual(resolveOpenRequest(request, config, slots), request)
    })

    it("keeps the event to wait for as it is, and refuses what is no name", () => {
        assert.deepEqual(resolveOpenRequest({url: "about:blank", wait: "networkAlmostIdle"}, config, slots).wait, {events: ["networkAlmostIdle"]})
        assert.throws(() => resolveOpenRequest({url: "about:blank", wait: "load now"}, config, slots), status(400, /Invalid wait/))
        assert.throws(() => resolveOpenRequest({url: "about:blank", wait: true}, config, slots), status(400, /Invalid wait/))
    })

    it("takes a wait of digits as milliseconds, up to a minute", () => {
        assert.deepEqual(checkWait("250"), {events: [], msec: 250})
        assert.deepEqual(checkWait(250), {events: [], msec: 250})
        assert.deepEqual(checkWait("0"), {events: [], msec: 0})
        assert.deepEqual(checkWait(60000), {events: [], msec: 60000})
        assert.equal(checkWait(undefined), undefined)
        for (const wait of ["60001", 60001, -1, "-1", 1.5, "1.5", ""]) assert.throws(() => checkWait(wait), status(400, /^Invalid wait/), String(wait))
    })

    it("takes a list of events and times, and the shortest of the times", () => {
        assert.deepEqual(checkWait(["networkAlmostIdle", "3000"]), {events: ["networkAlmostIdle"], msec: 3000})
        assert.deepEqual(checkWait([500, "load", 3000, "networkIdle"]), {events: ["load", "networkIdle"], msec: 500})
        assert.deepEqual(checkWait(["load"]), {events: ["load"]})
        assert.equal(checkWait([]), undefined)
        for (const wait of [["load", "a b"], ["load", 60001], [["load"]], ["load", ""]]) assert.throws(() => checkWait(wait), status(400, /^Invalid wait/), JSON.stringify(wait))
    })

    it("refuses a URL that is not http:, https: or about:", () => {
        for (const url of ["file:///etc/passwd", "javascript:alert(1)", "chrome://settings/", "example.test", "", undefined, 1]) {
            assert.throws(() => resolveOpenRequest({url}, config, slots), status(400, /^Invalid url/), String(url))
        }
        assert.throws(() => resolveOpenRequest(undefined, config, slots), status(400, /^Invalid url/))
    })

    it("refuses a width without a height, and a size out of range", () => {
        const url = "about:blank"
        assert.throws(() => resolveOpenRequest({url, width: 1280}, config, slots), status(400, /both width and height/))
        assert.throws(() => resolveOpenRequest({url, width: 499, height: 500}, config, slots), status(400, /^Invalid width: 499 \(500 to 1920\)/))
        assert.throws(() => resolveOpenRequest({url, width: 1280, height: 1921}, config, slots), status(400, /^Invalid height: 1921/))
        assert.throws(() => resolveOpenRequest({url, width: "1280", height: 960}, config, slots), status(400, /^Invalid width/))
    })

    it("refuses either side of a size for PUT", () => {
        for (const body of [{width: 1280, height: 960}, {width: 1280}, {height: 960}]) {
            assert.throws(() => checkNoSize({url: "about:blank", ...body}), status(400, /^PUT takes no width or height/), JSON.stringify(body))
        }
        checkNoSize({url: "about:blank", width: null})
        checkNoSize(undefined)
    })

    it("takes the bounds of a size from the image's configuration", () => {
        const url = "about:blank"
        const bounded = resolveConfig({screen: {width: 1024, height: 768, minWidth: 800, minHeight: 600, maxWidth: 1100, maxHeight: 900}}, "wayuse.config.ts")
        assert.equal(resolveOpenRequest({url, width: 800, height: 900}, bounded, slots).width, 800)
        assert.throws(() => resolveOpenRequest({url, width: 799, height: 768}, bounded, slots), status(400, /^Invalid width: 799 \(800 to 1100\)/))
        assert.throws(() => resolveOpenRequest({url, width: 1024, height: 901}, bounded, slots), status(400, /^Invalid height: 901 \(600 to 900\)/))
    })

    it("refuses an unknown context, and answers 503 while sway has no output", () => {
        assert.throws(() => resolveOpenRequest({url: "about:blank", context: "incognito"}, config, slots), status(400, /^Invalid context/))
        assert.throws(() => resolveOpenRequest({url: "about:blank"}, config, []), status(503, /no output/))
    })

    it("turns a button in bindsym's notation into CDP's button and modifier bits", () => {
        assert.deepEqual(resolveClickRequest({x: 10, y: 20}), {at: {x: 10, y: 20}, button: "left", buttons: 1, modifiers: 0})
        assert.deepEqual(resolveClickRequest({x: 0, y: 0, button: "ctrl+shift+button3"}), {at: {x: 0, y: 0}, button: "right", buttons: 2, modifiers: 10})
        assert.deepEqual(resolveClickRequest({x: 0, y: 0, button: "mod1+mod4+Button2"}), {at: {x: 0, y: 0}, button: "middle", buttons: 4, modifiers: 5})
    })

    it("keeps the event a click waits for, and refuses what is no name", () => {
        assert.deepEqual(resolveClickRequest({x: 1, y: 2, wait: "load"}).wait, {events: ["load"]})
        assert.throws(() => resolveClickRequest({x: 1, y: 2, wait: "a b"}), status(400, /Invalid wait/))
    })

    it("takes any point, and refuses a click without coordinates and a button CDP has none for", () => {
        assert.deepEqual(resolveClickRequest({x: 81.5, y: 0.25}), {at: {x: 81.5, y: 0.25}, button: "left", buttons: 1, modifiers: 0})
        assert.deepEqual(resolveClickRequest({x: -20, y: 9000}), {at: {x: -20, y: 9000}, button: "left", buttons: 1, modifiers: 0})
        for (const body of [undefined, {x: 1}, {x: "1", y: 0}, {x: 0, y: Infinity}]) {
            assert.throws(() => resolveClickRequest(body), status(400, /^Invalid [xy]/), JSON.stringify(body))
        }
        for (const button of ["button4", "button", "l", 1]) {
            assert.throws(() => resolveClickRequest({x: 0, y: 0, button}), status(400, /^Invalid button/), String(button))
        }
    })

    it("takes a selector in place of a point, and refuses both", () => {
        assert.equal(resolveClickRequest({selector: "#button"}).at, "#button")
        assert.throws(() => resolveClickRequest({selector: "#button", x: 1, y: 2}), status(400, /^Specify x and y, or selector/))
        assert.throws(() => resolveClickRequest({selector: ""}), status(400, /^Invalid selector/))
    })

    it("takes a tab id of CDP's shape alone", () => {
        const id = "0123456789ABCDEF0123456789ABCDEF"
        assert.equal(checkTabId(id), id)
        for (const bad of ["", "abc", id.toLowerCase(), `${id}0`, "../slot/HEADLESS-1"]) {
            assert.throws(() => checkTabId(bad), status(400, /^Invalid tab/), bad)
        }
    })
})
