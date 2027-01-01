import assert from "node:assert/strict"
import {describe, it} from "node:test"
import {resolveConfig} from "../../build/config.ts"
import {HttpError} from "../http-error.ts"
import {checkTabId, checkWait, resolveClickRequest, resolveOpenRequest} from "./chrome-request.ts"

const TITLE = "server/chrome/chrome-request.test.ts"

const status = (code: number, message: RegExp) => (error: unknown): boolean => error instanceof HttpError && error.status === code && message.test(error.message)

describe(TITLE, () => {
    const config = resolveConfig({screen: {width: 1920, height: 1080}}, "wayuse.config.ts")

    it("fills in nothing, as a tab that is there keeps its own", () => {
        assert.deepEqual(resolveOpenRequest({url: "https://example.test/"}, config), {url: "https://example.test/"})
    })

    it("keeps what is given", () => {
        const request = {url: "about:blank", slot: "HEADLESS-2", width: 1024, height: 768, context: "temporary", replace: false, tab: "@phone"}
        assert.deepEqual(resolveOpenRequest(request, config), request)
    })

    it("keeps the event to wait for as it is, and refuses what is no name", () => {
        assert.deepEqual(resolveOpenRequest({url: "about:blank", wait: "networkAlmostIdle"}, config).wait, {events: ["networkAlmostIdle"]})
        assert.throws(() => resolveOpenRequest({url: "about:blank", wait: "load now"}, config), status(400, /Invalid wait/))
        assert.throws(() => resolveOpenRequest({url: "about:blank", wait: true}, config), status(400, /Invalid wait/))
    })

    it("takes a wait of digits as milliseconds, up to a minute", () => {
        assert.deepEqual(checkWait("250"), {events: [], msec: 250})
        assert.deepEqual(checkWait(250), {events: [], msec: 250})
        assert.deepEqual(checkWait("0"), {events: [], msec: 0})
        assert.deepEqual(checkWait(60000), {events: [], msec: 60000})
        assert.equal(checkWait(undefined), undefined)
        for (const wait of ["60001", 60001, -1, "-1", 1.5, "1.5", ""]) assert.throws(() => checkWait(wait), status(400, /^Invalid wait/), String(wait))
    })

    it("takes a name of a tab that a shell and a URL need not quote", () => {
        const nameOf = (tab: unknown) => resolveOpenRequest({url: "about:blank", tab}, config).tab
        for (const name of ["@my-tab-1", "@a.b_C", "@2027-01-31T09:00:00+09:00"]) assert.equal(nameOf(name), name)
        for (const name of ["phone", "@", "@a b", "@a/b", "@é", "0123456789ABCDEF0123456789ABCDEF", 1]) assert.throws(() => nameOf(name), status(400, /^Invalid tab: /), String(name))
    })

    it("gives the window the size of the device, unless it has one of its own or fills the screen", () => {
        const phone = {width: 393, height: 852, mobile: true}
        const withPhone = resolveConfig({apps: {chrome: {devices: {phone}}}}, "wayuse.config.ts")
        const url = "about:blank"
        assert.deepEqual(resolveOpenRequest({url, device: "phone"}, withPhone), {url, width: 393, height: 852, device: phone})
        assert.deepEqual(resolveOpenRequest({url, device: "phone", width: 800, height: 600}, withPhone), {url, width: 800, height: 600, device: phone})
        assert.deepEqual(resolveOpenRequest({url, device: "phone", replace: true}, withPhone), {url, replace: true, device: phone})
        assert.throws(() => resolveOpenRequest({url, device: "tablet"}, withPhone), status(400, /^Unknown device: tablet$/))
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
            assert.throws(() => resolveOpenRequest({url}, config), status(400, /^Invalid url/), String(url))
        }
        assert.throws(() => resolveOpenRequest(undefined, config), status(400, /^Invalid url/))
    })

    it("refuses a width without a height, and a size out of range", () => {
        const url = "about:blank"
        assert.throws(() => resolveOpenRequest({url, width: 1280}, config), status(400, /both width and height/))
        assert.throws(() => resolveOpenRequest({url, width: 499, height: 500}, config), status(400, /^Invalid width: 499 \(500 to 1920\)/))
        assert.throws(() => resolveOpenRequest({url, width: 1280, height: 1921}, config), status(400, /^Invalid height: 1921/))
        assert.throws(() => resolveOpenRequest({url, width: "1280", height: 960}, config), status(400, /^Invalid width/))
    })

    it("takes the bounds of a size from the image's configuration", () => {
        const url = "about:blank"
        const bounded = resolveConfig({screen: {width: 1024, height: 768, minWidth: 800, minHeight: 600, maxWidth: 1100, maxHeight: 900}}, "wayuse.config.ts")
        assert.equal(resolveOpenRequest({url, width: 800, height: 900}, bounded).width, 800)
        assert.throws(() => resolveOpenRequest({url, width: 799, height: 768}, bounded), status(400, /^Invalid width: 799 \(800 to 1100\)/))
        assert.throws(() => resolveOpenRequest({url, width: 1024, height: 901}, bounded), status(400, /^Invalid height: 901 \(600 to 900\)/))
    })

    it("refuses a size for a window that fills the screen", () => {
        for (const size of [{width: 800, height: 600}, {width: 800}, {height: 600}]) assert.throws(() => resolveOpenRequest({url: "about:blank", replace: true, ...size}, config), status(400, /^replace fills the screen/))
    })

    it("refuses a replace that is not a boolean", () => {
        for (const replace of ["true", 1]) assert.throws(() => resolveOpenRequest({url: "about:blank", replace}, config), status(400, /^Invalid replace/))
    })

    it("refuses an unknown context", () => {
        assert.throws(() => resolveOpenRequest({url: "about:blank", context: "incognito"}, config), status(400, /^Invalid context/))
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
