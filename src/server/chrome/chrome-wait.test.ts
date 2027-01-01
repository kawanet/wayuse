import assert from "node:assert/strict"
import {describe, it, type TestContext} from "node:test"
import {TAB_ID, createCDPServer} from "../../test-utils/cdp-server.ts"
import {waitFor} from "../../test-utils/fake-chrome.ts"
import {HttpError} from "../http-error.ts"
import {waitForLoad, withLoad} from "./chrome-wait.ts"
import {createSharedCDP} from "./shared-cdp.ts"

const TITLE = "server/chrome/chrome-wait.test.ts"

// Nothing listens there, so a connection would fail the test.
const NO_CHROME = createSharedCDP("http://127.0.0.1:1")

// Longer than any test takes, so a wait that ends was not ended by it.
const LONG = 60000

const setup = async (t: TestContext) => {
    const {sent, event, cdpOrigin, ...chrome} = await createCDPServer(t, {"Page.getFrameTree": {frameTree: {frame: {id: "FRAME", loaderId: "OLD"}}}})
    return {
        ...chrome,
        shared: createSharedCDP(cdpOrigin),
        watched: () => waitFor(() => sent.includes("page Page.setLifecycleEventsEnabled")),
        emit: (name: string, loaderId = "NEW") => event("Page.lifecycleEvent", {frameId: "FRAME", loaderId, name}),
    }
}

describe(TITLE, () => {
    it("waits for a time without Chrome", async () => {
        const start = performance.now()
        await waitForLoad(NO_CHROME, "T", {events: [], msec: 50})
        // A timer may fire a little early by this clock.
        assert.ok(performance.now() - start >= 45)
    })

    it("waits for a time after the action, and resolves to its result", async () => {
        let ended = Infinity
        const action = async () => {
            ended = performance.now()
            return "result"
        }
        assert.equal(await withLoad(NO_CHROME, "T", {events: [], msec: 50}, action), "result")
        assert.ok(performance.now() - ended >= 45)
    })

    it("ends at the event ahead of the time", async t => {
        const {shared, watched, emit} = await setup(t)
        const done = waitForLoad(shared, TAB_ID, {events: ["load"], msec: LONG})
        await watched()
        emit("load", "OLD")
        await done
    })

    it("ends at the time without the event, and leaves no session", async t => {
        const {shared, sessions} = await setup(t)
        await waitForLoad(shared, TAB_ID, {events: ["networkIdle"], msec: 50})
        await waitFor(() => !sessions())
        assert.equal(sessions(), 0)
    })

    it("counts the time from the end of the action, and the events from before it", async t => {
        const {shared, emit} = await setup(t)
        let ended = Infinity
        const slow = async () => {
            await new Promise(resolve => setTimeout(resolve, 100))
            ended = performance.now()
            return "slow"
        }
        assert.equal(await withLoad(shared, TAB_ID, {events: ["load"], msec: 50}, slow), "slow")
        assert.ok(performance.now() - ended >= 45)

        const loading = async () => {
            emit("load")
            return "loading"
        }
        assert.equal(await withLoad(shared, TAB_ID, {events: ["load"], msec: LONG}, loading), "loading")
    })

    it("fails as the tab closes, with a time too", async t => {
        const {shared, watched, closeTab} = await setup(t)
        const done = assert.rejects(waitForLoad(shared, TAB_ID, {events: ["load"], msec: LONG}), (error: unknown) => error instanceof HttpError && error.status === 404)
        await watched()
        closeTab()
        await done
    })
})
