import assert from "node:assert/strict"
import {describe, it} from "node:test"
import {fakeExec} from "../../test-utils/fake-server.ts"
import type {Exec} from "../exec.ts"
import {clearSlot} from "../slot/slot.ts"
import {getSwayWindows} from "../sway/swaymsg.ts"
import {createBrowserContexts} from "./browser-context.ts"
import type {CDP} from "./cdp.ts"
import {exceptionMessageOf} from "./chrome-evaluate.ts"
import {cascadeOffset, prepareSlot} from "./chrome-open.ts"
import type {OpenRequest} from "./chrome-request.ts"
import {chromeWindowMark} from "./chrome-tab.ts"

const TITLE = "server/chrome/chrome-logic.test.ts"

// A Chrome reduced to what the contexts ask it: the contexts it has, and the pages in them.
const fakeChrome = (pages: {browserContextId: string}[]) => {
    const sent: string[] = []
    let made = 0
    const cdp: CDP = {
        send: async (method: string, params?: object) => {
            sent.push(`${method} ${JSON.stringify(params ?? {})}`)
            if (method === "Target.createBrowserContext") return {browserContextId: `CTX${++made}`}
            if (method === "Target.getTargets") return {targetInfos: pages.map(page => ({type: "page", ...page}))}
            if (method === "Target.getBrowserContexts") return {defaultBrowserContextId: "DEFAULT"}
            return {}
        },
        on: () => () => undefined,
        close: () => undefined,
    } as CDP
    return {cdp, sent}
}

// The recorded sway, which takes every other command and keeps it.
const fakeSway = () => {
    const sent: string[] = []
    const exec: Exec = async (file, args) => {
        if (file !== "swaymsg" || args[1] === "-t") return fakeExec(file, args)
        sent.push(args[1]!)
        return Buffer.from(`[{"success": true}]`)
    }
    return {sent, deps: {exec, runtimeDir: "/run/test", log: () => undefined}}
}

describe(TITLE, () => {
    // HEADLESS-1 of the recorded sway has no window.
    const unsized: OpenRequest = {url: "about:blank"}

    it("leaves the size of the screen as it is", async () => {
        const {deps, sent} = fakeSway()
        assert.equal(await prepareSlot(deps, "HEADLESS-1", {...unsized, replace: true}), "resize set width 100 ppt height 100 ppt, move position 0 0")
        assert.deepEqual(sent, [])
    })

    it("fills an empty screen with an added window that has no size", async () => {
        const {deps} = fakeSway()
        assert.equal(await prepareSlot(deps, "HEADLESS-1", unsized), "resize set width 100 ppt height 100 ppt, move position 0 0")
        assert.equal(await prepareSlot(deps, "HEADLESS-1", {...unsized, width: 1024, height: 768}), "move position 0 0")
        // HEADLESS-2 of the recorded sway has one.
        assert.equal(await prepareSlot(deps, "HEADLESS-2", unsized), "move position 44 44")
    })

    it("keeps the one window it is told to as it clears a screen", async () => {
        const {deps, sent} = fakeSway()
        const [own] = (await getSwayWindows(deps.exec)).get("HEADLESS-2")!
        await clearSlot(deps, "HEADLESS-2", own!.id)
        assert.deepEqual(sent, [])
    })

    it("steps an added window down to the right, and back to the corner at the tenth", () => {
        assert.deepEqual([0, 1, 2, 9, 10, 11].map(cascadeOffset), [0, 44, 88, 396, 0, 44])
    })

    it("names a window's mark after CDP's windowId", () => {
        assert.equal(chromeWindowMark(123), "chrome-window-123")
    })

    it("words an exception of the page in one line, without saying its first line twice", () => {
        assert.equal(exceptionMessageOf({text: "Uncaught", exception: {description: "TypeError: x is not a function\n    at <anonymous>:1:1"}}), "Uncaught TypeError: x is not a function\n    at <anonymous>:1:1")
        assert.equal(exceptionMessageOf({text: "Uncaught (in promise) Error: no", exception: {description: "Error: no\n    at f"}}), "Uncaught (in promise) Error: no\n    at f")
        assert.equal(exceptionMessageOf({text: "Uncaught", exception: {value: "a string"}}), `Uncaught "a string"`)
        assert.equal(exceptionMessageOf({text: "Uncaught"}), "Uncaught")
    })

    it("adds the place of an exception that has no stack, as a stack writes one", () => {
        assert.equal(exceptionMessageOf({text: "Uncaught", lineNumber: 6, columnNumber: 6, exception: {description: "SyntaxError: Unexpected token '='"}}), "Uncaught SyntaxError: Unexpected token '='\n    at <anonymous>:7:7")
        assert.equal(exceptionMessageOf({text: "Uncaught", lineNumber: 2, columnNumber: 0, exception: {value: "a string"}}), `Uncaught "a string"\n    at <anonymous>:3:1`)
        assert.equal(exceptionMessageOf({text: "Uncaught", lineNumber: 0, columnNumber: 0, exception: {description: "TypeError: no\n    at f (<anonymous>:3:14)"}}), "Uncaught TypeError: no\n    at f (<anonymous>:3:14)")
    })

    it("tells the default context, one it made, and any other", async () => {
        const {cdp} = fakeChrome([])
        const contexts = createBrowserContexts(() => undefined)
        const made = await contexts.create(cdp)
        const kindOf = await contexts.kindOf(cdp)
        assert.deepEqual(["DEFAULT", made, "INCOGNITO"].map(kindOf), ["default", "temporary", "other"])
    })

    it("disposes a temporary context left without a tab, and none that still has one or is still opening", async () => {
        const pages: {browserContextId: string}[] = []
        const {cdp, sent} = fakeChrome(pages)
        const contexts = createBrowserContexts(() => undefined)
        const disposed = () => sent.filter(line => line.startsWith("Target.disposeBrowserContext"))

        const used = await contexts.create(cdp)
        const empty = await contexts.create(cdp)
        const opening = await contexts.create(cdp)
        pages.push({browserContextId: used})
        contexts.opened(used)
        contexts.opened(empty)

        await contexts.sweep(cdp)
        assert.deepEqual(disposed(), [`Target.disposeBrowserContext {"browserContextId":"${empty}"}`])
        assert.deepEqual([used, empty, opening].map(await contexts.kindOf(cdp)), ["temporary", "other", "temporary"])

        await contexts.sweep(cdp)
        assert.equal(disposed().length, 1)
    })
})
