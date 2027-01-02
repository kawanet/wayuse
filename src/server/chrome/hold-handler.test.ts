import assert from "node:assert/strict"
import {describe, it, type TestContext} from "node:test"
import type {WayuseClient} from "wayuse"
import {WebSocket} from "ws"
import {type Answers, TAB_ID} from "../../test-utils/cdp-server.ts"
import {waitFor} from "../../test-utils/fake-chrome.ts"
import {createHoldServer} from "../../test-utils/hold-server.ts"
import {statusOf} from "../../test-utils/ws-client.ts"

const TITLE = "server/chrome/hold-handler.test.ts"

const URL = "https://example.com/"

describe(TITLE, () => {
    const setup = async (t: TestContext, first: unknown, answers?: Answers) => {
        const chrome = await createHoldServer(t, answers)
        const ws = new WebSocket(`ws://${chrome.origin}/app/chrome/hold`, {headers: {authorization: `Bearer ${chrome.token}`}})
        const received: WayuseClient.ChromeTab[] = []
        ws.on("message", data => received.push(JSON.parse(String(data))))
        const closed = new Promise<string>(resolve => ws.once("close", (code, reason) => resolve(`${code} ${reason}`.trimEnd())))
        ws.once("open", () => ws.send(typeof first === "string" ? first : JSON.stringify(first)))
        // Chrome has let its window go, and so has the server all that it had of it.
        const gone = async () => {
            await waitFor(() => !chrome.opened() && !chrome.sessions() && !chrome.kept())
            assert.deepEqual([chrome.opened(), chrome.sessions(), chrome.kept()], [false, 0, undefined])
            assert.ok(chrome.connections() <= 1)
        }
        return {...chrome, ws, received, closed, gone, started: () => waitFor(() => received.length > 0)}
    }

    it("answers with the tab, and closes the window as the client leaves", async t => {
        const {ws, started, received, opened, gone} = await setup(t, {url: URL})
        await started()
        const [tab] = received
        assert.deepEqual([tab?.id, tab?.target.url, tab?.sway?.output], [TAB_ID, URL, "HEADLESS-1"])
        assert.equal(opened(), true)
        ws.close()
        await gone()
        assert.equal(received.length, 1)
    })

    it("closes the window as the server stops, and tells the client why", async t => {
        const {started, stop, opened, closed, gone} = await setup(t, {url: URL})
        await started()
        await stop()
        assert.equal(opened(), false)
        assert.equal(await closed, "1011 The server is stopping")
        await gone()
    })

    it("tells the client without a wait for the tab, as the server ends once the tab is closed", async t => {
        const {started, stop, closed} = await setup(t, {url: URL}, {"Target.closeTarget": () => new Promise(() => {})})
        await started()
        void stop()
        assert.equal(await closed, "1011 The server is stopping")
    })

    it("reads nothing of the page to close it, so a busy one is closed in time", async t => {
        let busy = false
        const {started, stop, sent, gone} = await setup(t, {url: URL}, {
            "Runtime.evaluate": () => busy ? new Promise(() => {}) : {result: {value: {visibilityState: "visible", readyState: "complete"}}},
        })
        await started()
        busy = true
        const before = sent.length
        await stop()
        assert.deepEqual(sent.slice(before).filter(line => line.endsWith("Runtime.evaluate")), [])
        await gone()
    })

    it("opens no more tabs once the server is stopping", async t => {
        const {ws, origin, token, started, stop, closed, sent, gone} = await setup(t, {url: URL})
        await started()
        const stopped = stop()
        const other = new WebSocket(`ws://${origin}/app/chrome/hold`, {headers: {authorization: `Bearer ${token}`}})
        const refused = new Promise<string>(resolve => other.once("close", (code, reason) => resolve(`${code} ${reason}`)))
        other.once("open", () => other.send(JSON.stringify({url: URL})))
        assert.equal(await refused, "1011 The server is stopping")
        await stopped
        await closed
        assert.equal(sent.filter(line => line.endsWith("Target.createTarget")).length, 1)
        ws.close()
        await gone()
    })

    // A hold whose tab exists, while the server has yet to attach to it.
    const setupOpening = async (t: TestContext) => {
        let answer!: () => void
        const asked = new Promise<void>(resolve => {
            answer = resolve
        })
        const chrome = await setup(t, {url: URL}, {
            "Target.attachToTarget": async () => {
                await asked
                return {sessionId: "page"}
            },
        })
        await waitFor(() => chrome.sent.includes("- Target.attachToTarget"))
        // What the server does as it stops.
        const stop = async () => {
            let stopped = false
            const all = chrome.stop().then(() => {
                stopped = true
            })
            await new Promise(resolve => setTimeout(resolve, 20))
            assert.deepEqual([stopped, chrome.opened()], [false, true])
            answer()
            await all
            assert.equal(chrome.opened(), false)
        }
        return {...chrome, stop}
    }

    it("stops with the tab closed, where the server stops as the window opens", async t => {
        const {stop, closed, gone} = await setupOpening(t)
        await stop()
        assert.equal(await closed, "1011 The server is stopping")
        await gone()
    })

    it("stops with the tab closed, where the client left as the window opened", async t => {
        const {ws, closed, stop, gone} = await setupOpening(t)
        ws.close()
        await closed
        await stop()
        await gone()
    })

    it("tells when the tab was opened", async t => {
        const {ws, started, received, gone} = await setup(t, {url: URL})
        await started()
        assert.match(received[0]!.openedAt!, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/)
        assert.ok(Math.abs(Date.now() - Date.parse(received[0]!.openedAt!)) < 5000)
        ws.close()
        await gone()
    })

    it("gives the tab its name, and closes the tab for everyone as the first of the clients leaves", async t => {
        const {ws, origin, token, started, received, tabs, sent, gone} = await setup(t, {url: URL, tab: "@phone"})
        await started()
        assert.deepEqual([received[0]?.name, tabs.idOf("@phone")], ["@phone", TAB_ID])

        const other = new WebSocket(`ws://${origin}/app/chrome/hold`, {headers: {authorization: `Bearer ${token}`}})
        other.once("open", () => other.send(JSON.stringify({url: "https://example.net/", tab: "@phone"})))
        const tab = await new Promise<WayuseClient.ChromeTab>(resolve => other.once("message", data => resolve(JSON.parse(String(data)))))
        assert.deepEqual([tab.id, tab.name, tab.target.url], [TAB_ID, "@phone", "https://example.net/"])
        assert.equal(sent.filter(line => line.endsWith("Target.createTarget")).length, 1)

        const ended = new Promise(resolve => other.once("close", resolve))
        ws.close()
        assert.equal(await ended, 1000)
        await gone()
        assert.throws(() => tabs.idOf("@phone"), /Tab not found: @phone/)
    })

    it("has the name only once the page has come", async t => {
        const {ws, sent, tabs, gone} = await setup(t, {url: URL, tab: "@phone"}, {"Page.getNavigationHistory": {entries: [{}]}})
        await waitFor(() => sent.includes("page Page.getNavigationHistory"))
        assert.throws(() => tabs.idOf("@phone"), /Tab not found: @phone/)
        ws.close()
        await gone()
    })

    it("gives the page of the new window a size that is asked for, ahead of the URL", async t => {
        const sizes: object[] = []
        const answers = {
            "Browser.setContentsSize": (params: object) => {
                sizes.push(params)
                return {}
            },
        }
        const sized = await setup(t, {url: URL, width: 800, height: 600}, answers)
        await sized.started()
        assert.deepEqual(sizes, [{windowId: 1, width: 800, height: 600}])
        assert.ok(sized.sent.indexOf("- Browser.setContentsSize") < sized.sent.indexOf("page Page.navigate"))
        sized.ws.close()
        await sized.gone()

        const unsized = await setup(t, {url: URL}, answers)
        await unsized.started()
        assert.equal(sizes.length, 1)
        unsized.ws.close()
        await unsized.gone()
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
        const {started, sent, kept, sessions, ws, gone} = await setup(t, {url: URL, device: "phone"}, answers)
        await started()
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
        ws.close()
        await gone()
    })

    it("takes a size of the window over the device's", async t => {
        const sizes: object[] = []
        const answers = {
            "Browser.setContentsSize": (params: object) => {
                sizes.push(params)
                return {}
            },
        }
        const {started, ws, gone} = await setup(t, {url: URL, device: "screen", width: 800, height: 600}, answers)
        await started()
        assert.deepEqual(sizes, [{windowId: 1, width: 800, height: 600}])
        ws.close()
        await gone()
    })

    it("leaves to Chrome what the device does not say", async t => {
        const set: object[] = []
        const answers = {
            "Emulation.setUserAgentOverride": (params: object) => {
                set.push(params)
                return {}
            },
        }
        const {started, sent, kept, ws, gone} = await setup(t, {url: URL, device: "language"}, answers)
        await started()
        // An empty userAgent is Chrome's own.
        assert.deepEqual(set, [{userAgent: "", acceptLanguage: "ja,en"}])
        assert.deepEqual([sent.filter(line => line.includes("setDeviceMetrics")), kept()?.viewport], [[], undefined])
        ws.close()
        await gone()
    })

    it("gives the User-Agent to a frame of another site before the frame goes on", async t => {
        const {started, sent, event, ws, gone} = await setup(t, {url: URL, device: "agent"})
        await started()
        event("Target.attachedToTarget", {sessionId: "frame"})
        await waitFor(() => sent.includes("frame Runtime.runIfWaitingForDebugger"))
        assert.deepEqual(sent.filter(line => line.startsWith("frame")), ["frame Emulation.setUserAgentOverride", "frame Target.setAutoAttach", "frame Runtime.runIfWaitingForDebugger"])
        ws.close()
        await gone()
    })

    it("sets neither of them unless asked", async t => {
        const {started, sent, ws, gone} = await setup(t, {url: URL})
        await started()
        assert.deepEqual(sent.filter(line => line.includes("Emulation")), [])
        ws.close()
        await gone()
    })

    it("ends as the tab closes, and as the time is up", async t => {
        const closing = await setup(t, {url: URL})
        await closing.started()
        closing.closeTab()
        assert.equal(await closing.closed, "1000")

        const timed = await setup(t, {url: URL, maxTime: 50})
        assert.equal(await timed.closed, "1000")
        assert.equal(timed.received.length, 1)
        await timed.gone()
    })

    it("closes the window of a client that leaves before the page has come", async t => {
        // The history never tells that the page is there, so the opening goes on.
        const {ws, sent, received, gone} = await setup(t, {url: URL}, {"Page.getNavigationHistory": {entries: [{}]}})
        await waitFor(() => sent.includes("page Page.getNavigationHistory"))
        ws.close()
        await gone()
        assert.deepEqual(received, [])
    })

    it("changes nothing for a client that leaves as it waits for the name", async t => {
        let entries = [{}]
        const {ws, origin, token, show, sent, gone} = await setup(t, {url: URL, tab: "@phone"}, {"Page.getNavigationHistory": () => ({entries})})
        await waitFor(() => sent.includes("page Page.getNavigationHistory"))

        const other = new WebSocket(`ws://${origin}/app/chrome/hold`, {headers: {authorization: `Bearer ${token}`}})
        await new Promise(resolve => other.once("open", resolve))
        other.send(JSON.stringify({url: URL, tab: "@phone", replace: true}))
        // The server answers the ping once it has read the message.
        other.ping()
        await new Promise(resolve => other.once("pong", resolve))
        other.close()
        await new Promise(resolve => other.once("close", resolve))

        ws.close()
        await gone()
        entries = [{}, {}]
        // The name comes to this one only after the one that left.
        await show({url: URL, tab: "@phone"})
        assert.equal(sent.filter(line => line.endsWith("Target.createTarget")).length, 2)
    })

    it("forgets the tab of a client that leaves while the layout is set", async t => {
        let answer: () => void = () => assert.fail("not asked yet")
        const answered = new Promise<object>(resolve => {
            answer = () => resolve({})
        })
        const {ws, sent, gone} = await setup(t, {url: URL, device: "screen"}, {"Emulation.setDeviceMetricsOverride": () => answered})
        await waitFor(() => sent.includes("page Emulation.setDeviceMetricsOverride"))
        const count = sent.length
        ws.close()
        // The server has begun to close the window, and waits for the slot.
        await waitFor(() => sent.slice(count).includes("- Target.getTargets"))
        answer()
        await gone()
    })

    it("leaves no window behind a failure, and tells of it", async t => {
        const {closed, gone, received} = await setup(t, {url: URL, device: "agent"}, {"Emulation.setUserAgentOverride": new Error("refused")})
        assert.equal(await closed, "1011 Emulation.setUserAgentOverride: refused")
        assert.deepEqual(received, [])
        await gone()
    })

    it("tells that the tab was closed before it was there", async t => {
        const {sent, closed, closeTab, gone} = await setup(t, {url: URL}, {"Page.getNavigationHistory": {entries: [{}]}})
        await waitFor(() => sent.includes("page Page.getNavigationHistory"))
        closeTab()
        await gone()
        assert.equal(await closed, `1008 Tab not found: ${TAB_ID}`)
    })

    it("tells that Chrome has gone", async t => {
        const {started, closed, crash} = await setup(t, {url: URL})
        await started()
        crash()
        assert.equal(await closed, "1011 Chrome closed the connection")
    })

    it("refuses a first message that is wrong, before Chrome is asked", async t => {
        const refusals: [unknown, string][] = [
            ["{", "Invalid request"],
            [{}, "Missing parameter: url"],
            [{url: URL, maxtime: 500}, "Unknown parameter: maxtime"],
            [{url: URL, tab: "phone"}, 'Invalid tab: "phone"'],
            [{url: URL, device: "tablet"}, "Unknown device: tablet"],
            [{url: URL, device: "toString"}, "Unknown device: toString"],
            [{url: URL, device: ["phone"]}, "Unknown device: phone"],
            [{url: URL, maxTime: 0}, "Invalid maxTime: 0 (1 to 2147483647)"],
            [{url: URL, wait: "load"}, "Unknown parameter: wait"],
        ]
        await Promise.all(refusals.map(async ([first, reason]) => {
            const {closed, sent, received} = await setup(t, first)
            assert.equal(await closed, `1008 ${reason}`)
            assert.deepEqual([sent, received], [[], []])
        }))
    })

    it("takes a token as the other WebSockets do", async t => {
        const {origin} = await createHoldServer(t)
        assert.equal(await statusOf(`http://${origin}/app/chrome/hold`), 401)
    })
})
