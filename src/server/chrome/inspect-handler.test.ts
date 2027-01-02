import assert from "node:assert/strict"
import {describe, it, type TestContext} from "node:test"
import type {WayuseClient} from "wayuse"
import {WebSocket} from "ws"
import {waitFor} from "../../test-utils/fake-chrome.ts"
import {EPOCH, TAB, createInspectServer, type Answers} from "../../test-utils/inspect-server.ts"
import {statusOf} from "../../test-utils/ws-client.ts"
import {requestOf} from "./inspect-handler.ts"
import {createOpenedTabs} from "./opened-tabs.ts"
import type {SharedCDP} from "./shared-cdp.ts"

const TITLE = "server/chrome/inspect-handler.test.ts"

type Message = WayuseClient.ChromeInspectMessage

describe(TITLE, () => {
    // Sends the first message, and keeps what comes: a message as it is, and a body as text in brackets.
    const setup = async (t: TestContext, first: unknown, answers?: Answers) => {
        const chrome = await createInspectServer(t, answers)
        const ws = new WebSocket(`ws://${chrome.origin}/app/chrome/inspect`, {headers: {authorization: `Bearer ${chrome.token}`}})
        const received: (Message | string)[] = []
        ws.on("message", (data, isBinary) => received.push(isBinary ? `[${data}]` : JSON.parse(String(data))))
        const closed = new Promise<string>(resolve => ws.once("close", (code, reason) => resolve(`${code} ${reason}`.trimEnd())))
        ws.once("open", () => ws.send(typeof first === "string" ? first : JSON.stringify(first)))
        return {...chrome, ws, received, closed, started: () => waitFor(() => received.length > 0)}
    }

    it("tells the start first, and ends as the tab closes", async t => {
        const {started, received, closed, closeTab, sent, sessions} = await setup(t, {tab: TAB.id})
        await started()
        const [{time, ...start}] = received as [Message]
        assert.deepEqual(start, {no: 0, start: {url: "https://example.com/login?", query: []}})
        assert.ok(Math.abs(Date.now() - time) < 5000)
        assert.deepEqual(sent.filter(line => line.startsWith("page")), ["page Network.enable", "page Target.setAutoAttach"])
        closeTab()
        assert.equal(await closed, "1000")
        assert.deepEqual((received.at(-1) as Message).end, {reason: "detachedFromTarget, 0/0 requests"})
        assert.equal(sessions(), 0)
    })

    it("sends no header, no query and no body that is not asked for", async t => {
        const {started, received, closed, closeTab, request, response, event, sent} = await setup(t, {tab: TAB.id})
        await started()
        request("A", 1, "POST", "https://example.com/api?token=1", {hasPostData: true})
        response("A", 2, {"set-cookie": "sid=secret"})
        event("Network.loadingFinished", {requestId: "A"})
        closeTab()
        assert.equal(await closed, "1000")
        assert.deepEqual(received.slice(1, -1), [
            {time: EPOCH + 1000, no: 1, request: {method: "POST", url: "https://example.com/api?", query: [], headers: []}},
            {time: EPOCH + 2000, no: 1, response: {status: 200, statusText: "OK", protocol: "http/1.1", headers: []}},
        ])
        assert.ok(!sent.some(line => /getRe/.test(line)))
    })

    it("sends what is asked for alone, each body right after its message", async t => {
        const first = {tab: TAB.id, url: ["*/api?id=*", "*/api/*"], header: ["x-*"], query: ["id", "next"], req: ["application/json"], res: ["text/*"]}
        const {started, received, closed, closeTab, request, response, event} = await setup(t, first, {A: {postData: "ask", body: "answer"}, B: new Error("No resource")})
        await started()
        assert.deepEqual((received[0] as Message).start, {url: "https://example.com/login?", query: [["next", "1"]]})
        request("A", 1, "POST", "https://example.com/api?id=7&token=1", {hasPostData: true})
        response("A", 2, {"X-Id": "7\n8", "content-type": "text/plain; charset=utf-8", "date": "today"})
        event("Network.loadingFinished", {requestId: "A"})
        request("other", 3, "GET", "https://example.com/other")
        request("B", 4, "GET", "https://example.com/api/gone")
        response("B", 5, {"content-type": "text/plain"})
        event("Network.loadingFinished", {requestId: "B"})
        event("Network.loadingFailed", {requestId: "other", timestamp: 6, errorText: "net::ERR_FAILED"})
        await waitFor(() => received.length === 7)
        closeTab()
        assert.equal(await closed, "1000")

        const at = (no: number) => received.flatMap((message, i) => (typeof message !== "string" && message.no === no ? [message, ...message.body ? [received[i + 1]] : []] : []))
        assert.deepEqual(at(1), [
            {time: EPOCH + 1000, no: 1, request: {method: "POST", url: "https://example.com/api?", query: [["id", "7"]], headers: []}, body: true, contentType: "application/json"},
            "[ask]",
            {time: EPOCH + 2000, no: 1, response: {status: 200, statusText: "OK", protocol: "http/1.1", headers: [["X-Id", "7"], ["X-Id", "8"]]}, body: true, contentType: "text/plain; charset=utf-8"},
            "[answer]",
        ])
        assert.deepEqual(at(2), [])
        assert.deepEqual((at(3) as Message[]).map(({body}) => body), [undefined, false])
    })

    it("tells why a request failed", async t => {
        const {started, received, closed, closeTab, request, event} = await setup(t, {tab: TAB.id})
        await started()
        request("A", 1, "GET", "https://example.com/")
        event("Network.loadingFailed", {requestId: "A", timestamp: 2, errorText: "net::ERR_CONNECTION_REFUSED"})
        closeTab()
        await closed
        assert.deepEqual(received.at(-2), {time: EPOCH + 2000, no: 1, failure: "net::ERR_CONNECTION_REFUSED"})
    })

    it("watches a frame and a worker before they go on, and asks the session that has the body", async t => {
        const {started, received, event, request, response, sent} = await setup(t, {tab: TAB.id, res: ["*"]}, {A: {body: "from worker"}})
        await started()
        event("Target.attachedToTarget", {sessionId: "worker", targetInfo: {type: "worker"}, waitingForDebugger: true})
        await waitFor(() => sent.includes("worker Runtime.runIfWaitingForDebugger"))
        assert.deepEqual(sent.filter(line => line.startsWith("worker")), ["worker Network.enable", "worker Target.setAutoAttach", "worker Runtime.runIfWaitingForDebugger"])
        request("A", 1, "GET", "https://example.com/worker.js")
        response("A", 2, {}, "worker")
        event("Network.loadingFinished", {requestId: "A"}, "worker")
        event("Target.detachedFromTarget", {sessionId: "worker"})
        await waitFor(() => received.includes("[from worker]"))
        assert.equal(received.at(-1), "[from worker]")
        assert.ok(sent.includes("worker Network.getResponseBody"))
    })

    it("sends what is left as the time is up", async t => {
        const {started, received, closed, request, response} = await setup(t, {tab: TAB.id, res: ["*"], maxTime: 200, maxCount: 2})
        await started()
        request("A", 1, "GET", "https://example.com/events")
        response("A", 2)
        assert.equal(await closed, "1000")
        assert.deepEqual((received as Message[]).map(({no, body, end}) => [no, body, end?.reason]), [[0, undefined, undefined], [1, undefined, undefined], [1, undefined, undefined], [0, undefined, "max-time 200, 1/1 requests"]])
    })

    it("counts the requests that no pattern chose", async t => {
        const {started, received, closed, closeTab, request, response} = await setup(t, {tab: TAB.id, url: ["*id=7*"]})
        await started()
        request("A", 1, "GET", "https://example.com/?id=7")
        response("A", 2)
        request("B", 3, "GET", "https://example.com/late")
        closeTab()
        assert.equal(await closed, "1000")
        assert.deepEqual((received.slice(1) as Message[]).map(({end}) => end), [{reason: "detachedFromTarget, 0/2 requests"}])
    })

    it("ends after 10 seconds unless a time is given", () => {
        const timeOf = (more: object) => requestOf(JSON.stringify({tab: TAB.id, ...more}), createOpenedTabs({} as SharedCDP)).maxTime
        assert.equal(timeOf({}), 10000)
        assert.equal(timeOf({maxCount: 1}), 10000)
        assert.equal(timeOf({maxTime: 3600000}), 3600000)
    })

    it("ends at the last of the responses asked for, and counts a failure too", async t => {
        const {started, received, closed, request, response, event, sessions} = await setup(t, {tab: TAB.id, url: ["*/api/*"], maxTime: 60000, maxCount: 3})
        await started()
        request("other", 1, "GET", "https://example.com/other")
        response("other", 2)
        for (const id of ["A", "B", "C", "D", "E"]) request(id, 3, "GET", `https://example.com/api/${id}`)
        response("B", 4)
        // It fails after its response, and is one all the same.
        event("Network.loadingFailed", {requestId: "B", timestamp: 5, errorText: "net::ERR_ABORTED"})
        event("Network.loadingFailed", {requestId: "A", timestamp: 6, errorText: "net::ERR_FAILED"})
        response("D", 7)
        response("C", 8)
        response("E", 9)
        assert.equal(await closed, "1000")
        const answers = (received as Message[]).filter(({response, failure}) => response || failure)
        assert.deepEqual(answers.map(({no, failure}) => [no, failure]), [[3, undefined], [3, "net::ERR_ABORTED"], [2, "net::ERR_FAILED"], [5, undefined]])
        // C and E are not among them, as neither was printed before the last response.
        assert.deepEqual((received.at(-1) as Message).end, {reason: "max-count 3, 3/4 requests"})
        await waitFor(() => sessions() === 0)
        assert.equal(sessions(), 0)
    })

    it("waits for the body of the last response, and sends nothing of the others", async t => {
        const {started, received, closed, request, response, event} = await setup(t, {tab: TAB.id, res: ["*"], maxCount: 1}, {B: {body: "answer"}})
        await started()
        request("A", 1, "GET", "https://example.com/events")
        response("A", 2)
        request("B", 3, "GET", "https://example.com/")
        response("B", 4)
        event("Network.loadingFinished", {requestId: "B"})
        assert.equal(await closed, "1000")
        assert.deepEqual(received.slice(1, -1).map(message => (typeof message === "string" ? message : [message.no, message.body])), [[1, undefined], [2, undefined], [2, true], "[answer]"])
    })

    it("counts each response of a redirect", async t => {
        const {started, received, closed, request, response, event} = await setup(t, {tab: TAB.id, maxCount: 2})
        await started()
        request("A", 1, "GET", "https://example.com/")
        event("Network.requestWillBeSent", {
            requestId: "A", timestamp: 2, wallTime: EPOCH / 1000 + 2, request: {method: "GET", url: "https://example.com/home", headers: {}},
            redirectHasExtraInfo: false, redirectResponse: {status: 302, statusText: "Found", headers: {}},
        })
        response("A", 3)
        assert.equal(await closed, "1000")
        assert.deepEqual((received as Message[]).flatMap(({no, response}) => (response ? [[no, response.status]] : [])), [[1, 302], [2, 200]])
    })

    it("lets the tab go as the client leaves", async t => {
        const {started, ws, sessions, sent, lines} = await setup(t, {tab: TAB.id})
        await started()
        assert.equal(sessions(), 1)
        ws.close()
        await waitFor(() => sessions() === 0)
        assert.equal(sessions(), 0)
        assert.ok(sent.includes("page Network.disable"))
        assert.deepEqual(lines, [])
    })

    it("refuses a first message that is wrong, before Chrome is asked", async t => {
        const refusals: [unknown, string][] = [
            ["{", "Invalid request"],
            ["null", "Missing parameter: tab"],
            [{tab: TAB.id, max_time: 500}, "Unknown parameter: max_time"],
            [{tab: "T"}, "Invalid tab: T"],
            [{tab: "\u3042".repeat(200)}, `Invalid tab: ${"\u3042".repeat(35)}\ufffd`],
            [{tab: TAB.id, url: "*"}, "Invalid url"],
            [{tab: TAB.id, query: "*"}, "Invalid query"],
            [{tab: TAB.id, res: [1]}, "Invalid res"],
            [{tab: TAB.id, res: ["*/*", "json"]}, "Invalid res: json (write it like application/json or image/*)"],
            [{tab: TAB.id, maxTime: 0}, "Invalid maxTime: 0 (1 to 2147483647)"],
            [{tab: TAB.id, maxTime: 2147483648}, "Invalid maxTime: 2147483648 (1 to 2147483647)"],
            [{tab: TAB.id, maxTime: "10"}, 'Invalid maxTime: "10" (1 to 2147483647)'],
            [{tab: TAB.id, maxCount: 0}, "Invalid maxCount: 0 (1 to 9007199254740991)"],
            [{tab: TAB.id, maxCount: 1.5}, "Invalid maxCount: 1.5 (1 to 9007199254740991)"],
            [{tab: TAB.id, maxCount: "1"}, 'Invalid maxCount: "1" (1 to 9007199254740991)'],
        ]
        await Promise.all(refusals.map(async ([first, reason]) => {
            const {closed, sent, received} = await setup(t, first)
            assert.equal(await closed, `1008 ${reason}`)
            assert.deepEqual([sent, received], [[], []])
        }))
    })

    it("tells a tab that is not there from a Chrome that is not", async t => {
        const missing = await setup(t, {tab: "F".repeat(32)})
        assert.equal(await missing.closed, `1008 Tab not found: ${"F".repeat(32)}`)
        assert.deepEqual(missing.lines, [])

        const {started, received, closed, crash, request, lines} = await setup(t, {tab: TAB.id})
        await started()
        request("A", 1, "GET", "https://example.com/")
        // Its headers on the wire have not come, so it is still waiting.
        await new Promise(resolve => setTimeout(resolve, 50))
        crash()
        assert.equal(await closed, "1011 Chrome closed the connection")
        assert.equal((received.at(-1) as Message).no, 1)
        assert.equal(lines.length, 1)
    })

    it("takes a token as the other WebSockets do", async t => {
        const {origin} = await createInspectServer(t)
        assert.equal(await statusOf(`http://${origin}/app/chrome/inspect`), 401)
        assert.equal(await statusOf(`http://${origin}/app/chrome/inspect`, "v1.wayuse, ticket.nosuch"), 403)
    })
})
