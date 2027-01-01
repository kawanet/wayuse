import assert from "node:assert/strict"
import {describe, it} from "node:test"
import {TAB_ID} from "../../test-utils/cdp-server.ts"
import {waitFor} from "../../test-utils/fake-chrome.ts"
import {createHoldServer} from "../../test-utils/hold-server.ts"
import {HttpError} from "../http-error.ts"

const TITLE = "server/chrome/chrome-show.test.ts"

const url = "https://example.com/"
const next = "https://example.net/"

describe(TITLE, () => {
    const count = (sent: string[], method: string) => sent.filter(line => line.endsWith(` ${method}`)).length

    it("leaves the tab with its name and its device, until the server stops", async t => {
        const {show, kept, tabs, sessions, opened, stop} = await createHoldServer(t)
        assert.equal(await show({url, tab: "@phone", device: "phone"}), TAB_ID)
        assert.deepEqual([tabs.idOf("@phone"), kept()?.viewport, sessions()], [TAB_ID, {width: 393, height: 852}, 1])
        await stop()
        assert.deepEqual([opened(), kept()], [false, undefined])
        await assert.rejects(show({url}), /The server is stopping/)
    })

    it("opens the URL in the tab that has the name", async t => {
        const {show, sent} = await createHoldServer(t)
        // The second of them waits for the first, which has yet to make the tab.
        assert.deepEqual(await Promise.all([show({url, tab: "@a"}), show({url: next, tab: "@a"})]), [TAB_ID, TAB_ID])
        assert.deepEqual([count(sent, "Target.createTarget"), count(sent, "Page.navigate")], [1, 2])
    })

    it("opens a new tab once the one of the name has closed", async t => {
        const {show, sent, closeTab, kept} = await createHoldServer(t)
        await show({url, tab: "@a"})
        closeTab()
        await waitFor(() => !kept())
        await show({url, tab: "@a"})
        assert.equal(count(sent, "Target.createTarget"), 2)
    })

    it("changes what the request says of an open tab, and nothing else", async t => {
        const agents: unknown[] = []
        const sizes: unknown[] = []
        const {show, sent, kept} = await createHoldServer(t, {
            "Emulation.setUserAgentOverride": ({userAgent}) => ({sent: agents.push(userAgent)}),
            "Browser.setContentsSize": ({width}) => ({sent: sizes.push(width)}),
        })
        await show({url, tab: "@a", device: "phone"})
        await show({url: next, tab: "@a"})
        assert.deepEqual([agents.length, sizes, kept()?.viewport?.width], [1, [393], 393])
        await show({url: next, tab: "@a", width: 800, height: 600})
        assert.deepEqual([agents.length, sizes], [1, [393, 800]])

        // A device without a layout takes off that of the one before.
        await show({url: next, tab: "@a", device: "language"})
        assert.deepEqual([agents.at(-1), kept()?.viewport, count(sent, "Emulation.clearDeviceMetricsOverride")], ["", undefined, 1])
    })

    it("gives a frame to come the device set last, and not the one before", async t => {
        const agents: string[] = []
        const {show, event, sent} = await createHoldServer(t, {"Emulation.setUserAgentOverride": ({acceptLanguage = "none"}) => ({sent: agents.push(acceptLanguage)})})
        await show({url, tab: "@a", device: "agent"})
        await show({url, tab: "@a", device: "language"})
        agents.length = 0
        event("Target.attachedToTarget", {sessionId: "frame"})
        await waitFor(() => sent.includes("frame Runtime.runIfWaitingForDebugger"))
        assert.deepEqual(agents, ["ja,en"])
    })

    it("refuses another screen or another context for an open tab, which stays as it is", async t => {
        const {show, sent} = await createHoldServer(t)
        await show({url, tab: "@a"})
        const refusal = (message: string) => (error: unknown) => error instanceof HttpError && error.status === 400 && error.message === message
        await assert.rejects(show({url: next, tab: "@a", slot: "HEADLESS-2"}), refusal("@a is on HEADLESS-1, not on HEADLESS-2"))
        await assert.rejects(show({url: next, tab: "@a", context: "temporary"}), refusal("@a has the default context, not temporary"))
        await show({url, tab: "@a", slot: "HEADLESS-1", context: "default"})
        assert.equal(count(sent, "Page.navigate"), 2)
    })

    it("waits for no event where the URL loads nothing", async t => {
        const {show} = await createHoldServer(t, {"Page.getFrameTree": {frameTree: {frame: {id: "main", loaderId: "1"}}}})
        await show({url, tab: "@a"})
        // Chrome answers Page.navigate without a loaderId for a URL that differs in its "#" alone.
        await show({url: `${url}#top`, tab: "@a", wait: "load"})
    })

    it("empties a page that does not answer, ahead of all that waits for the page", async t => {
        let crashed = false
        const urls: string[] = []
        const {show, sent, event} = await createHoldServer(t, {
            "Inspector.enable": () => {
                if (crashed) event("Inspector.targetCrashed", {})
                return {}
            },
            "Page.navigate": ({url}) => {
                crashed = false
                urls.push(url)
                return {loaderId: "2"}
            },
            "Page.enable": () => (crashed ? new Promise<object>(() => {}) : {}),
        })
        await show({url, tab: "@a"})
        crashed = true
        await show({url: next, tab: "@a"})
        assert.deepEqual(urls, [url, "about:blank", next])
        assert.equal(count(sent, "Target.createTarget"), 1)
    })

    it("leaves a page that asks whether to leave it", async t => {
        let asks = false
        let accept: (() => void) | undefined
        const {show, event} = await createHoldServer(t, {
            "Page.navigate": () => {
                if (!asks) return {}
                event("Page.javascriptDialogOpening", {type: "beforeunload"})
                return new Promise<object>(resolve => {
                    accept = () => resolve({loaderId: "2"})
                })
            },
            "Page.handleJavaScriptDialog": params => {
                assert.deepEqual(params, {accept: true})
                accept!()
                return {}
            },
        })
        await show({url, tab: "@a"})
        asks = true
        await show({url: next, tab: "@a"})
        assert.ok(accept)
    })
})
