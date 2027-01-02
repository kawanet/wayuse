import assert from "node:assert/strict"
import {describe, it} from "node:test"
import type {WayuseClient} from "wayuse"
import {WebSocket} from "ws"
import {TAB_ID} from "../../test-utils/cdp-server.ts"
import {waitFor} from "../../test-utils/fake-chrome.ts"
import {connectHold} from "../../test-utils/hold-server.ts"
import {runHold} from "./chrome-hold.ts"
import type {ChromeDeps} from "./chrome-tab.ts"
import {createSharedCDP} from "./shared-cdp.ts"

const TITLE = "server/chrome/chrome-hold.test.ts"

const URL = "https://example.com/"

describe(TITLE, () => {
    it("answers with the tab, and closes the window as the client leaves", async t => {
        const {ws, started, received, opened, sent, gone} = await connectHold(t, {url: URL, width: 800, height: 600})
        await started()
        const [tab] = received
        assert.deepEqual([tab?.id, tab?.target.url, tab?.sway?.output], [TAB_ID, URL, "HEADLESS-1"])
        assert.equal(opened(), true)
        // What the first message asks of the window is passed on.
        assert.ok(sent.includes("- Browser.setContentsSize"))
        ws.close()
        await gone()
        assert.equal(received.length, 1)
    })

    it("tells when the tab was opened", async t => {
        const {ws, started, received, gone} = await connectHold(t, {url: URL})
        await started()
        assert.match(received[0]!.openedAt!, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/)
        assert.ok(Math.abs(Date.now() - Date.parse(received[0]!.openedAt!)) < 5000)
        ws.close()
        await gone()
    })

    it("gives the tab its name, and closes the tab for everyone as the first of the clients leaves", async t => {
        const {ws, origin, token, started, received, tabs, sent, gone} = await connectHold(t, {url: URL, tab: "@phone"})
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
        const {ws, sent, tabs, gone} = await connectHold(t, {url: URL, tab: "@phone"}, {"Page.getNavigationHistory": {entries: [{}]}})
        await waitFor(() => sent.includes("page Page.getNavigationHistory"))
        assert.throws(() => tabs.idOf("@phone"), /Tab not found: @phone/)
        ws.close()
        await gone()
    })

    it("ends as the tab closes, and as the time is up", async t => {
        const closing = await connectHold(t, {url: URL})
        await closing.started()
        closing.closeTab()
        assert.equal(await closing.closed, "1000")

        const timed = await connectHold(t, {url: URL, maxTime: 50})
        assert.equal(await timed.closed, "1000")
        assert.equal(timed.received.length, 1)
        await timed.gone()
    })

    it("closes the window of a client that leaves before the page has come", async t => {
        // The history never tells that the page is there, so the opening goes on.
        const {ws, sent, received, gone} = await connectHold(t, {url: URL}, {"Page.getNavigationHistory": {entries: [{}]}})
        await waitFor(() => sent.includes("page Page.getNavigationHistory"))
        ws.close()
        await gone()
        assert.deepEqual(received, [])
    })

    it("changes nothing for a client that leaves as it waits for the name", async t => {
        let entries = [{}]
        const {ws, origin, token, show, sent, gone} = await connectHold(t, {url: URL, tab: "@phone"}, {"Page.getNavigationHistory": () => ({entries})})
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
        const {ws, sent, gone} = await connectHold(t, {url: URL, device: "screen"}, {"Emulation.setDeviceMetricsOverride": () => answered})
        await waitFor(() => sent.includes("page Emulation.setDeviceMetricsOverride"))
        const count = sent.length
        ws.close()
        // The server has begun to close the window, and waits for the slot.
        await waitFor(() => sent.slice(count).includes("- Target.getTargets"))
        answer()
        await gone()
    })

    it("leaves no window behind a failure, and tells of it", async t => {
        const {closed, gone, received} = await connectHold(t, {url: URL, device: "agent"}, {"Emulation.setUserAgentOverride": new Error("refused")})
        assert.equal(await closed, "1011 Emulation.setUserAgentOverride: refused")
        assert.deepEqual(received, [])
        await gone()
    })

    it("tells that the tab was closed before it was there", async t => {
        const {sent, closed, closeTab, gone} = await connectHold(t, {url: URL}, {"Page.getNavigationHistory": {entries: [{}]}})
        await waitFor(() => sent.includes("page Page.getNavigationHistory"))
        closeTab()
        await gone()
        assert.equal(await closed, `1008 Tab not found: ${TAB_ID}`)
    })

    it("tells that Chrome has gone", async t => {
        const {started, closed, crash} = await connectHold(t, {url: URL})
        await started()
        crash()
        assert.equal(await closed, "1011 Chrome closed the connection")
    })

    it("opens nothing for a client that has left already", async () => {
        const ws = {OPEN: 1, readyState: 3, once: () => undefined} as unknown as WebSocket
        // Nothing listens at the origin, so a connection to Chrome would fail.
        await assert.doesNotReject(runHold(ws, {chrome: createSharedCDP("http://127.0.0.1:9")} as ChromeDeps, {url: "https://example.com/"}))
    })
})
