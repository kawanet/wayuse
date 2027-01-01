import assert from "node:assert/strict"
import {describe, it, type TestContext} from "node:test"
import {TAB_ID, createCDPServer, type Answers} from "../../test-utils/cdp-server.ts"
import {waitFor} from "../../test-utils/fake-chrome.ts"
import {createSharedCDP} from "./shared-cdp.ts"
import type {SessionSetup} from "./tab-session.ts"

const TITLE = "server/chrome/shared-cdp.test.ts"

describe(TITLE, () => {
    const setup = async (t: TestContext, answers?: Answers) => {
        const chrome = await createCDPServer(t, answers)
        const count = (line: string) => chrome.sent.filter(sent => sent === line).length
        return {...chrome, count, shared: createSharedCDP(chrome.cdpOrigin)}
    }

    it("has one connection and one session for all who use the tab at the time", async t => {
        const {shared, connections, sessions, count} = await setup(t)
        const [a, b] = await Promise.all([shared.attach(TAB_ID), shared.attach(TAB_ID), shared.connect()])
        a.close()
        a.close()
        await b.send("Runtime.evaluate", {}, b.sessionId)
        assert.deepEqual([connections(), sessions(), count("- Target.attachToTarget")], [1, 1, 1])
        b.close()
        await waitFor(() => !sessions())
        await shared.withSession(TAB_ID, async () => undefined)
        assert.deepEqual([connections(), count("- Target.attachToTarget")], [1, 2])
    })

    it("connects again after Chrome has gone, and tells who was attached", async t => {
        const {shared, crash, connections} = await setup(t, {"Runtime.evaluate": () => new Promise(() => {})})
        let gone = 0
        const tab = await shared.attach(TAB_ID, () => gone++)
        const pending = assert.rejects(tab.send("Runtime.evaluate", {}, tab.sessionId), /CDP closed/)
        crash()
        await pending
        assert.equal(gone, 1)
        tab.close()
        await shared.withSession(TAB_ID, async () => undefined)
        assert.equal(connections(), 1)
    })

    it("tries again after a failure to connect or to attach", async t => {
        const refused = createSharedCDP("http://127.0.0.1:1")
        for (let i = 0; i < 2; i++) await assert.rejects(refused.attach(TAB_ID), {status: 503})

        let ids: string[] = []
        const {shared, sessions} = await setup(t, {"Target.getTargets": () => ({targetInfos: ids.map(targetId => ({targetId, type: "page"}))})})
        const both = [shared.attach(TAB_ID), shared.attach(TAB_ID)]
        for (const attached of both) await assert.rejects(attached, {status: 404, message: `Tab not found: ${TAB_ID}`})
        ids = [TAB_ID]
        await shared.attach(TAB_ID)
        assert.equal(sessions(), 1)
    })

    it("ends what is waiting as the tab closes", async t => {
        const {shared, sent, closeTab} = await setup(t, {"Runtime.evaluate": () => new Promise(() => {})})
        const tab = await shared.attach(TAB_ID)
        const pending = assert.rejects(tab.send("Runtime.evaluate", {}, tab.sessionId), {status: 404, message: `Tab closed: ${TAB_ID}`})
        await waitFor(() => sent.includes("page Runtime.evaluate"))
        closeTab()
        await pending
    })

    it("sends nothing and hears nothing once its share is closed", async t => {
        const {shared, event, count} = await setup(t)
        const [a, b] = await Promise.all([shared.attach(TAB_ID), shared.attach(TAB_ID)])
        const heard: string[] = []
        a.on("Page.loadEventFired", () => heard.push("a"))
        b.on("Page.loadEventFired", () => heard.push("b"))
        a.close()
        await assert.rejects(a.send("Page.navigate", {}, a.sessionId), /CDP closed/)
        event("Page.loadEventFired", {}, "another tab")
        event("Page.loadEventFired", {})
        await waitFor(() => heard.length > 0)
        assert.deepEqual([heard, count("page Page.navigate")], [["b"], 0])
    })

    it("takes no listener and no setup once its share is closed", async t => {
        const {shared, event, count} = await setup(t)
        const [a, b] = await Promise.all([shared.attach(TAB_ID), shared.attach(TAB_ID)])
        a.close()
        let heard = 0
        a.on("Page.loadEventFired", () => heard++)
        await assert.rejects(a.setUp({enable: (cdp, sessionId) => [cdp.send("Network.enable", {}, sessionId)]}), /CDP closed/)
        const fired = new Promise<void>(resolve => b.on("Page.loadEventFired", () => resolve()))
        event("Page.loadEventFired", {})
        await fired
        assert.deepEqual([heard, count("page Network.enable")], [0, 0])
    })

    it("tells that the tab has closed while it is set up", async t => {
        const {shared, sent, closeTab} = await setup(t, {"Network.enable": () => new Promise(() => {})})
        const tab = await shared.attach(TAB_ID)
        const pending = assert.rejects(tab.setUp({enable: (cdp, sessionId) => [cdp.send("Network.enable", {}, sessionId)]}), {status: 404, message: `Tab closed: ${TAB_ID}`})
        await waitFor(() => sent.includes("page Network.enable"))
        closeTab()
        await pending
    })

    it("turns a shared setup on once, and off after the last of its users", async t => {
        const {shared, sessions, count} = await setup(t)
        const network: SessionSetup = {
            enable: (cdp, sessionId) => [cdp.send("Network.enable", {}, sessionId)],
            disable: (cdp, sessionId) => cdp.send("Network.disable", {}, sessionId),
        }
        const [a, b, held] = await Promise.all([shared.attach(TAB_ID), shared.attach(TAB_ID), shared.attach(TAB_ID)])
        await Promise.all([a.setUp(network), b.setUp(network)])
        a.close()
        await held.send("Page.enable", {}, held.sessionId)
        assert.deepEqual([count("page Network.enable"), count("page Network.disable")], [1, 0])
        b.close()
        await held.send("Page.enable", {}, held.sessionId)
        assert.deepEqual([count("page Network.disable"), sessions()], [1, 1])
    })

    it("sets up a worker once for all, whether it is there before the setup or comes after", async t => {
        const {shared, event, sent} = await setup(t)
        const tab = await shared.attach(TAB_ID)
        const setupOf = (method: string): SessionSetup => ({enable: (cdp, sessionId) => [cdp.send(method, {}, sessionId)]})
        await tab.setUp(setupOf("Emulation.setUserAgentOverride"))
        event("Target.attachedToTarget", {sessionId: "worker"})
        await waitFor(() => sent.includes("worker Runtime.runIfWaitingForDebugger"))
        await tab.setUp(setupOf("Network.enable"))
        event("Target.attachedToTarget", {sessionId: "nested"}, "worker")
        await waitFor(() => sent.includes("nested Runtime.runIfWaitingForDebugger"))
        const of = (session: string) => sent.filter(line => line.startsWith(`${session} `)).map(line => line.slice(session.length + 1))
        assert.deepEqual(of("worker"), ["Emulation.setUserAgentOverride", "Target.setAutoAttach", "Runtime.runIfWaitingForDebugger", "Network.enable", "Target.setAutoAttach"])
        assert.deepEqual(of("nested"), ["Emulation.setUserAgentOverride", "Network.enable", "Target.setAutoAttach", "Runtime.runIfWaitingForDebugger"])
    })
})
