// A hold as the server stops.

import assert from "node:assert/strict"
import {describe, it, type TestContext} from "node:test"
import {WebSocket} from "ws"
import {waitFor} from "../../test-utils/fake-chrome.ts"
import {connectHold} from "../../test-utils/hold-server.ts"

const TITLE = "server/chrome/chrome-hold-stop.test.ts"

const URL = "https://example.com/"

describe(TITLE, () => {
    it("closes the window as the server stops, and tells the client why", async t => {
        const {started, stop, opened, closed, gone} = await connectHold(t, {url: URL})
        await started()
        await stop()
        assert.equal(opened(), false)
        assert.equal(await closed, "1011 The server is stopping")
        await gone()
    })

    it("tells the client without a wait for the tab, as the server ends once the tab is closed", async t => {
        const {started, stop, closed} = await connectHold(t, {url: URL}, {"Target.closeTarget": () => new Promise(() => {})})
        await started()
        void stop()
        assert.equal(await closed, "1011 The server is stopping")
    })

    it("reads nothing of the page to close it, so a busy one is closed in time", async t => {
        let busy = false
        const {started, stop, sent, gone} = await connectHold(t, {url: URL}, {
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
        const {ws, origin, token, started, stop, closed, sent, gone} = await connectHold(t, {url: URL})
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
    const connectOpening = async (t: TestContext) => {
        let answer!: () => void
        const asked = new Promise<void>(resolve => {
            answer = resolve
        })
        const chrome = await connectHold(t, {url: URL}, {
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
        const {stop, closed, gone} = await connectOpening(t)
        await stop()
        assert.equal(await closed, "1011 The server is stopping")
        await gone()
    })

    it("stops with the tab closed, where the client left as the window opened", async t => {
        const {ws, closed, stop, gone} = await connectOpening(t)
        ws.close()
        await closed
        await stop()
        await gone()
    })
})
