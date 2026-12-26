import assert from "node:assert/strict"
import {after, before, beforeEach, describe, it} from "node:test"
import {WebSocket} from "ws"
import {type FakeChrome, createFakeChrome, waitFor} from "../../test-utils/fake-chrome.ts"
import {socketOf, statusOf} from "../../test-utils/ws-client.ts"

const TITLE = "server/chrome/devtools-proxy.test.ts"

const openWs = (url: string, protocols?: string[], headers?: Record<string, string>) => new Promise<WebSocket>((resolve, reject) => {
    const ws = new WebSocket(url, protocols, {headers})
    ws.once("open", () => resolve(ws))
    ws.once("error", reject)
})

const nextMessage = (ws: WebSocket) => new Promise<{data: Buffer, isBinary: boolean}>((resolve, reject) => {
    ws.once("message", (data, isBinary) => resolve({data: Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer), isBinary}))
    ws.once("error", reject)
})

const waitClosed = (ws: WebSocket) => new Promise<{code: number, reason: string}>(resolve => {
    ws.once("close", (code, reason) => resolve({code, reason: reason.toString()}))
})

describe(TITLE, () => {
    let chrome: FakeChrome

    before(async () => {
        chrome = await createFakeChrome()
    })

    beforeEach(() => chrome.reset())

    after(() => chrome.close())

    it("relays text and binary frames with Bearer auth and strips client auth headers from Chrome", async () => {
        const ws = await openWs(`ws://${chrome.proxyOrigin}/app/chrome/devtools/browser`, undefined, {
            authorization: chrome.bearer,
            origin: "https://wayuse.example.test",
        })
        try {
            const replyPromise = nextMessage(ws)
            ws.send(JSON.stringify({id: 1, method: "Browser.getVersion"}))
            const reply = await replyPromise
            assert.equal(reply.isBinary, false)
            assert.deepEqual(JSON.parse(reply.data.toString()), {id: 1, result: {echo: "Browser.getVersion", browserId: "first-id"}})

            const binPromise = nextMessage(ws)
            ws.send(Buffer.from([1, 2, 3, 4]), {binary: true})
            const bin = await binPromise
            assert.equal(bin.isBinary, true)
            assert.deepEqual(bin.data, Buffer.from([1, 2, 3, 4]))

            assert.equal(chrome.upstreamRequests.length, 1)
            const [upstreamReq] = chrome.upstreamRequests
            assert.equal(upstreamReq?.headers.authorization, undefined)
            assert.equal(upstreamReq?.headers.origin, undefined)
            assert.equal(upstreamReq?.headers["sec-websocket-protocol"], undefined)
        } finally {
            ws.close()
        }

        await waitFor(() => chrome.lines.some(line => line.startsWith("chrome devtools closed")))
        assert.match(chrome.lines.join("\n"), /^chrome devtools closed \d+ bytes \d+ ms$/m)
    })

    it("relays with a one-time ticket and strips the subprotocol from Chrome", async () => {
        const ticket = chrome.tickets.issue()
        const ws = await openWs(`ws://${chrome.proxyOrigin}/app/chrome/devtools/browser`, ["v1.wayuse", `ticket.${ticket}`])
        assert.equal(ws.protocol, "v1.wayuse")
        const replyPromise = nextMessage(ws)
        ws.send(JSON.stringify({id: 2, method: "Target.getTargets"}))
        const reply = await replyPromise
        assert.deepEqual(JSON.parse(reply.data.toString()), {id: 2, result: {echo: "Target.getTargets", browserId: "first-id"}})
        const [upstreamReq] = chrome.upstreamRequests
        assert.equal(upstreamReq?.headers["sec-websocket-protocol"], undefined)
        assert.equal(upstreamReq?.headers.authorization, undefined)
        ws.close()

        // The ticket is single-use.
        assert.equal(await statusOf(`http://${chrome.proxyOrigin}/app/chrome/devtools/browser`, `v1.wayuse, ticket.${ticket}`), 403)
    })

    it("resolves /json/version on each connection so Chrome restarts work without restarting the server", async () => {
        chrome.browserId = "restarted-id"
        const ws = await openWs(`ws://${chrome.proxyOrigin}/app/chrome/devtools/browser`, undefined, {authorization: chrome.bearer})
        try {
            const replyPromise = nextMessage(ws)
            ws.send(JSON.stringify({id: 3, method: "Browser.getVersion"}))
            const reply = await replyPromise
            assert.deepEqual(JSON.parse(reply.data.toString()), {id: 3, result: {echo: "Browser.getVersion", browserId: "restarted-id"}})
        } finally {
            ws.close()
        }
    })

    it("propagates normal close codes and handles reserved close codes without crashing", async () => {
        const wsCode = await openWs(`ws://${chrome.proxyOrigin}/app/chrome/devtools/browser`, undefined, {authorization: chrome.bearer})
        const closedCode = waitClosed(wsCode)
        wsCode.send(JSON.stringify({id: 1, method: "Test.closeCode"}))
        assert.deepEqual(await closedCode, {code: 4000, reason: "bye"})

        const wsNoCode = await openWs(`ws://${chrome.proxyOrigin}/app/chrome/devtools/browser`, undefined, {authorization: chrome.bearer})
        const closedNoCode = waitClosed(wsNoCode)
        wsNoCode.send(JSON.stringify({id: 2, method: "Test.closeNoCode"}))
        assert.equal((await closedNoCode).code, 1005)

        const wsTerm = await openWs(`ws://${chrome.proxyOrigin}/app/chrome/devtools/browser`, undefined, {authorization: chrome.bearer})
        const closedTerm = waitClosed(wsTerm)
        wsTerm.send(JSON.stringify({id: 3, method: "Test.terminate"}))
        assert.equal((await closedTerm).code, 1006)
    })

    it("closes the upstream Chrome connection when the client disconnects", async () => {
        const ws = await openWs(`ws://${chrome.proxyOrigin}/app/chrome/devtools/browser`, undefined, {authorization: chrome.bearer})
        await waitFor(() => chrome.upstreamSockets.length === 1)
        const [upstream] = chrome.upstreamSockets
        assert.ok(upstream)
        const upstreamClosed = waitClosed(upstream)
        ws.close(1000, "done")
        assert.deepEqual(await upstreamClosed, {code: 1000, reason: "done"})
    })

    it("passes a ping on to Chrome, which answers it", async () => {
        const ws = await openWs(`ws://${chrome.proxyOrigin}/app/chrome/devtools/browser`, undefined, {authorization: chrome.bearer})
        try {
            await waitFor(() => chrome.upstreamSockets.length === 1)
            const pinged = new Promise<string>(resolve => chrome.upstreamSockets[0]!.once("ping", data => resolve(data.toString())))
            const ponged = new Promise<string>(resolve => ws.once("pong", data => resolve(data.toString())))
            ws.ping("hello")
            assert.equal(await pinged, "hello")
            assert.equal(await ponged, "hello")
        } finally {
            ws.close()
        }
    })

    it("answers a client that ends its side right after a frame", async () => {
        const socket = await socketOf(`http://${chrome.proxyOrigin}/app/chrome/devtools/browser`, `v1.wayuse, ticket.${chrome.tickets.issue()}`)
        let received = ""
        socket.on("data", chunk => {
            received += chunk.toString()
        })

        // A text frame, masked as a client's frames are.
        const payload = Buffer.from(JSON.stringify({id: 7, method: "Browser.getVersion"}))
        const mask = Buffer.from([1, 2, 3, 4])
        socket.end(Buffer.concat([Buffer.from([0x81, 0x80 | payload.length]), mask, payload.map((byte, i) => byte ^ mask[i % 4]!)]))

        await waitFor(() => received.includes("Browser.getVersion"))
        assert.match(received, /"echo":"Browser\.getVersion"/)
        socket.destroy()
    })

    it("delivers all frames of a burst to a client that reads late", async () => {
        const ws = await openWs(`ws://${chrome.proxyOrigin}/app/chrome/devtools/browser`, undefined, {authorization: chrome.bearer})
        try {
            const ids: number[] = []
            const done = new Promise<void>((resolve, reject) => {
                ws.on("message", data => {
                    ids.push((JSON.parse(String(data)) as {id: number}).id)
                    if (ids.length === 16) resolve()
                })
                ws.once("error", reject)
            })
            ws.pause()
            ws.send(JSON.stringify({id: 1, method: "Test.burst"}))
            // Keep the client paused briefly while Chrome bursts 8 MiB.
            await new Promise(resolve => setTimeout(resolve, 60))
            ws.resume()
            await done
            assert.deepEqual(ids, Array.from({length: 16}, (_, i) => i))
        } finally {
            ws.close()
        }
    })
})
