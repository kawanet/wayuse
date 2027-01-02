// What a new window is given ahead of the URL: a size, and a device of the configuration.

import assert from "node:assert/strict"
import {describe, it} from "node:test"
import {waitFor} from "../../test-utils/fake-chrome.ts"
import {createHoldServer} from "../../test-utils/hold-server.ts"

const TITLE = "server/chrome/chrome-open.test.ts"

const url = "https://example.com/"

describe(TITLE, () => {
    it("gives the page of the new window a size that is asked for, ahead of the URL", async t => {
        const sizes: object[] = []
        const answers = {
            "Browser.setContentsSize": (params: object) => {
                sizes.push(params)
                return {}
            },
        }
        const sized = await createHoldServer(t, answers)
        await sized.show({url, width: 800, height: 600})
        assert.deepEqual(sizes, [{windowId: 1, width: 800, height: 600}])
        assert.ok(sized.sent.indexOf("- Browser.setContentsSize") < sized.sent.indexOf("page Page.navigate"))

        const unsized = await createHoldServer(t, answers)
        await unsized.show({url})
        assert.equal(sizes.length, 1)
    })

    it("sets the layout and the User-Agent of the device ahead of the URL", async t => {
        const set: Record<string, object> = {}
        const keep = (name: string) => (params: object) => {
            set[name] = params
            return {}
        }
        const sizes: object[] = []
        const answers = {
            "Emulation.setDeviceMetricsOverride": keep("layout"),
            "Emulation.setUserAgentOverride": keep("userAgent"),
            "Browser.setContentsSize": (params: object) => {
                sizes.push(params)
                return {}
            },
        }
        const {show, sent, kept, sessions} = await createHoldServer(t, answers)
        await show({url, device: "phone"})
        assert.deepEqual(set, {
            layout: {width: 393, height: 852, deviceScaleFactor: 2, mobile: true},
            userAgent: {userAgent: "Mozilla/5.0 (iPhone)", platform: "iPhone"},
        })
        // Chrome puts navigator.platform back to its own as any session leaves the tab, so there is this one alone.
        assert.deepEqual([sessions(), sent.filter(line => /(attachTo|detachFrom)Target/.test(line))], [1, ["- Target.attachToTarget"]])
        // The window has the device's size too, though no screen may be that narrow.
        assert.deepEqual(sizes, [{windowId: 1, width: 393, height: 852}])
        assert.deepEqual(kept()?.viewport, {width: 393, height: 852})
        const order = ["Emulation.setUserAgentOverride", "Emulation.setDeviceMetricsOverride", "Page.navigate"].map(name => sent.indexOf(`page ${name}`))
        assert.deepEqual(order, [...order].sort((a, b) => a - b))
        assert.ok(order[0]! > 0)
    })

    it("takes a size of the window over the device's", async t => {
        const sizes: object[] = []
        const answers = {
            "Browser.setContentsSize": (params: object) => {
                sizes.push(params)
                return {}
            },
        }
        const {show} = await createHoldServer(t, answers)
        await show({url, device: "screen", width: 800, height: 600})
        assert.deepEqual(sizes, [{windowId: 1, width: 800, height: 600}])
    })

    it("leaves to Chrome what the device does not say", async t => {
        const set: object[] = []
        const answers = {
            "Emulation.setUserAgentOverride": (params: object) => {
                set.push(params)
                return {}
            },
        }
        const {show, sent, kept} = await createHoldServer(t, answers)
        await show({url, device: "language"})
        // An empty userAgent is Chrome's own.
        assert.deepEqual(set, [{userAgent: "", acceptLanguage: "ja,en"}])
        assert.deepEqual([sent.filter(line => line.includes("setDeviceMetrics")), kept()?.viewport], [[], undefined])
    })

    it("gives the User-Agent to a frame of another site before the frame goes on", async t => {
        const {show, sent, event} = await createHoldServer(t)
        await show({url, device: "agent"})
        event("Target.attachedToTarget", {sessionId: "frame"})
        await waitFor(() => sent.includes("frame Runtime.runIfWaitingForDebugger"))
        assert.deepEqual(sent.filter(line => line.startsWith("frame")), ["frame Emulation.setUserAgentOverride", "frame Target.setAutoAttach", "frame Runtime.runIfWaitingForDebugger"])
    })

    it("sets neither of them unless asked", async t => {
        const {show, sent} = await createHoldServer(t)
        await show({url})
        assert.deepEqual(sent.filter(line => line.includes("Emulation")), [])
    })
})
