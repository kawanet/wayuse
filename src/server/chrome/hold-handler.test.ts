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
        // Chrome has let its window go, and so has the server every connection.
        const gone = async () => {
            await waitFor(() => !chrome.opened() && chrome.connections() === 0)
            assert.deepEqual([chrome.opened(), chrome.connections(), chrome.holds.size], [false, 0, 0])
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

    it("tells when the tab was opened, and forgets the tabs that have gone", async t => {
        const {ws, started, received, times, gone} = await setup(t, {url: URL})
        times.set("GONE", 1)
        await started()
        assert.match(received[0]!.openedAt!, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/)
        assert.ok(Math.abs(Date.now() - Date.parse(received[0]!.openedAt!)) < 5000)
        assert.deepEqual([...times.keys()], [TAB_ID])
        ws.close()
        await gone()
    })

    it("gives the tab its name, until the client leaves", async t => {
        const {ws, origin, token, started, received, names, gone} = await setup(t, {url: URL, tab: "@phone"})
        await started()
        assert.deepEqual([received[0]?.name, names.idOf("@phone")], ["@phone", TAB_ID])

        const other = new WebSocket(`ws://${origin}/app/chrome/hold`, {headers: {authorization: `Bearer ${token}`}})
        const refused = new Promise<string>(resolve => other.once("close", (code, reason) => resolve(`${code} ${reason}`)))
        other.once("open", () => other.send(JSON.stringify({url: URL, tab: "@phone"})))
        assert.equal(await refused, "1008 Tab name in use: @phone")
        assert.equal(names.idOf("@phone"), TAB_ID)

        ws.close()
        await gone()
        names.take("@phone")
    })

    it("gives the name back when the open fails, or the client leaves before the page has come", async t => {
        const failed = await setup(t, {url: URL, tab: "@phone", userAgent: "x"}, {"Emulation.setUserAgentOverride": new Error("refused")})
        await failed.closed
        failed.names.take("@phone")

        const left = await setup(t, {url: URL, tab: "@phone"}, {"Page.getNavigationHistory": {entries: [{}]}})
        await waitFor(() => left.sent.includes("page Page.getNavigationHistory"))
        assert.throws(() => left.names.idOf("@phone"), /Tab not found: @phone/)
        left.ws.close()
        await left.gone()
        left.names.take("@phone")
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

    it("sets the viewport and the User-Agent ahead of the URL", async t => {
        const set: Record<string, object> = {}
        const keep = (name: string) => (params: object) => {
            set[name] = params
            return {}
        }
        const answers = {"Emulation.setDeviceMetricsOverride": keep("viewport"), "Emulation.setUserAgentOverride": keep("userAgent")}
        const {started, sent, ws, gone} = await setup(t, {url: URL, viewport: {width: 393, height: 852, scale: 2}, userAgent: "Mozilla/5.0 (iPhone)"}, answers)
        await started()
        assert.deepEqual(set, {
            viewport: {width: 393, height: 852, deviceScaleFactor: 2, mobile: true},
            userAgent: {userAgent: "Mozilla/5.0 (iPhone)"},
        })
        const order = ["Emulation.setUserAgentOverride", "Emulation.setDeviceMetricsOverride", "Page.navigate"].map(name => sent.indexOf(`page ${name}`))
        assert.deepEqual(order, [...order].sort((a, b) => a - b))
        assert.ok(order[0]! > 0)
        ws.close()
        await gone()
    })

    it("gives the User-Agent to a frame of another site before the frame goes on", async t => {
        const {started, sent, event, ws, gone} = await setup(t, {url: URL, userAgent: "Mozilla/5.0 (iPhone)"})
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

    it("forgets the tab of a client that leaves while the viewport is set", async t => {
        let answer: () => void = () => assert.fail("not asked yet")
        const answered = new Promise<object>(resolve => {
            answer = () => resolve({})
        })
        const {ws, sent, gone} = await setup(t, {url: URL, viewport: {width: 393, height: 852}}, {"Emulation.setDeviceMetricsOverride": () => answered})
        await waitFor(() => sent.includes("page Emulation.setDeviceMetricsOverride"))
        const count = sent.length
        ws.close()
        // The server has begun to close the window, and waits for the slot.
        await waitFor(() => sent.slice(count).includes("- Target.getTargets"))
        answer()
        await gone()
    })

    it("leaves no window behind a failure, and tells of it", async t => {
        const {closed, gone, received} = await setup(t, {url: URL, userAgent: "x"}, {"Emulation.setUserAgentOverride": new Error("refused")})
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
            [{}, "Invalid url: undefined"],
            [{url: URL, tab: "phone"}, 'Invalid tab: "phone"'],
            [{url: URL, viewport: "393x852"}, "Invalid width: undefined (320 to 16384)"],
            [{url: URL, viewport: {width: 319, height: 852}}, "Invalid width: 319 (320 to 16384)"],
            [{url: URL, viewport: {width: 393, height: 8193, scale: 2}}, "Invalid height: 8193 (320 to 8192)"],
            [{url: URL, viewport: {width: 393, height: 852, scale: 5}}, "Invalid scale: 5 (1 to 4)"],
            [{url: URL, userAgent: ""}, 'Invalid userAgent: ""'],
            [{url: URL, userAgent: "a\nb"}, 'Invalid userAgent: "a\\nb"'],
            [{url: URL, maxTime: 0}, "Invalid maxTime: 0 (1 to 2147483647)"],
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
