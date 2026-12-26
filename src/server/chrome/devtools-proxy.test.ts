import assert from "node:assert/strict"
import http from "node:http"
import net from "node:net"
import {after, before, beforeEach, describe, it} from "node:test"
import {WebSocket, WebSocketServer} from "ws"
import {generateKeyPair, signJwt} from "../../jwt/jwt-sign.ts"
import {parsePublicKey} from "../../jwt/jwt-verify.ts"
import {socketOf, statusOf} from "../../test-utils/ws-client.ts"
import {createAuthTickets} from "../auth/auth-ticket.ts"
import {createDevtoolsProxy} from "./devtools-proxy.ts"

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

const waitFor = async (predicate: () => boolean, timeoutMsec = 2000) => {
    const until = Date.now() + timeoutMsec
    while (!predicate() && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 10))
}

describe(TITLE, () => {
    const pair = generateKeyPair()
    const auth = {publicKey: parsePublicKey(pair.publicKey), audience: "wayuse"}
    const bearer = `Bearer ${signJwt({aud: "wayuse", sub: "alice"}, pair.privateKey)}`
    const tickets = createAuthTickets()

    let chromeHttp: http.Server
    let chromeWss: WebSocketServer
    let chromePort: number
    let browserId = "first-id"
    let versionStatus = 200
    let versionDelayMsec = 0
    let rejectUpgrade = false
    let upstreamRequests: http.IncomingMessage[] = []
    let upstreamSockets: WebSocket[] = []

    let proxyServer: http.Server
    let proxyOrigin: string
    let lines: string[] = []

    before(async () => {
        chromeWss = new WebSocketServer({noServer: true})
        chromeWss.on("connection", (ws, req) => {
            upstreamRequests.push(req)
            upstreamSockets.push(ws)
            // Echo frames back while preserving text vs binary so the test checks both directions and frame types.
            ws.on("message", (data, isBinary) => {
                if (isBinary) return ws.send(data, {binary: true})
                const message = JSON.parse(String(data)) as {id?: number, method?: string}
                if (message.method === "Test.terminate") return ws.terminate()
                if (message.method === "Test.closeCode") return ws.close(4000, "bye")
                if (message.method === "Test.closeNoCode") return ws.close()
                if (message.method === "Test.burst") {
                    const chunk = "x".repeat(512 * 1024)
                    for (let i = 0; i < 16; i++) ws.send(JSON.stringify({id: i, chunk}))
                    return
                }
                ws.send(JSON.stringify({id: message.id, result: {echo: message.method, browserId}}))
            })
        })

        chromeHttp = http.createServer((req, res) => {
            if (req.url !== "/json/version") {
                res.writeHead(404).end()
                return
            }
            const respond = () => {
                if (res.destroyed) return
                if (versionStatus !== 200) {
                    res.writeHead(versionStatus).end("error")
                    return
                }
                const body = JSON.stringify({webSocketDebuggerUrl: `ws://127.0.0.1:${chromePort}/devtools/browser/${browserId}`})
                res.writeHead(200, {"content-type": "application/json"}).end(body)
            }
            if (versionDelayMsec) setTimeout(respond, versionDelayMsec)
            else respond()
        })

        chromeHttp.on("upgrade", (req, socket, head) => {
            if (rejectUpgrade || req.url !== `/devtools/browser/${browserId}`) {
                socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n")
                return
            }
            chromeWss.handleUpgrade(req, socket, head, ws => chromeWss.emit("connection", ws, req))
        })

        await new Promise<void>(resolve => chromeHttp.listen(0, "127.0.0.1", resolve))
        chromePort = (chromeHttp.address() as net.AddressInfo).port

        const proxy = createDevtoolsProxy({
            auth,
            tickets,
            cdpOrigin: `http://127.0.0.1:${chromePort}`,
            log: line => lines.push(line),
            connectTimeoutMsec: 500,
        })
        proxyServer = http.createServer().on("upgrade", proxy)
        await new Promise<void>(resolve => proxyServer.listen(0, "127.0.0.1", resolve))
        proxyOrigin = `127.0.0.1:${(proxyServer.address() as net.AddressInfo).port}`
    })

    beforeEach(() => {
        browserId = "first-id"
        versionStatus = 200
        versionDelayMsec = 0
        rejectUpgrade = false
        upstreamRequests = []
        upstreamSockets = []
        lines = []
    })

    after(async () => {
        for (const ws of chromeWss.clients) ws.terminate()
        proxyServer.closeAllConnections()
        chromeHttp.closeAllConnections()
        await new Promise(resolve => proxyServer.close(resolve))
        await new Promise(resolve => chromeHttp.close(resolve))
    })

    it("relays text and binary frames with Bearer auth and strips client auth headers from Chrome", async () => {
        const ws = await openWs(`ws://${proxyOrigin}/app/chrome/devtools/browser`, undefined, {
            authorization: bearer,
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

            assert.equal(upstreamRequests.length, 1)
            const [upstreamReq] = upstreamRequests
            assert.equal(upstreamReq?.headers.authorization, undefined)
            assert.equal(upstreamReq?.headers.origin, undefined)
            assert.equal(upstreamReq?.headers["sec-websocket-protocol"], undefined)
        } finally {
            ws.close()
        }

        await waitFor(() => lines.some(line => line.startsWith("chrome devtools closed")))
        assert.match(lines.join("\n"), /^chrome devtools closed \d+ bytes \d+ ms$/m)
    })

    it("relays with a one-time ticket and strips the subprotocol from Chrome", async () => {
        const ticket = tickets.issue()
        const ws = await openWs(`ws://${proxyOrigin}/app/chrome/devtools/browser`, ["v1.wayuse", `ticket.${ticket}`])
        assert.equal(ws.protocol, "v1.wayuse")
        const replyPromise = nextMessage(ws)
        ws.send(JSON.stringify({id: 2, method: "Target.getTargets"}))
        const reply = await replyPromise
        assert.deepEqual(JSON.parse(reply.data.toString()), {id: 2, result: {echo: "Target.getTargets", browserId: "first-id"}})
        const [upstreamReq] = upstreamRequests
        assert.equal(upstreamReq?.headers["sec-websocket-protocol"], undefined)
        assert.equal(upstreamReq?.headers.authorization, undefined)
        ws.close()

        // The ticket is single-use.
        assert.equal(await statusOf(`http://${proxyOrigin}/app/chrome/devtools/browser`, `v1.wayuse, ticket.${ticket}`), 403)
    })

    it("resolves /json/version on each connection so Chrome restarts work without restarting the server", async () => {
        browserId = "restarted-id"
        const ws = await openWs(`ws://${proxyOrigin}/app/chrome/devtools/browser`, undefined, {authorization: bearer})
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
        const wsCode = await openWs(`ws://${proxyOrigin}/app/chrome/devtools/browser`, undefined, {authorization: bearer})
        const closedCode = waitClosed(wsCode)
        wsCode.send(JSON.stringify({id: 1, method: "Test.closeCode"}))
        assert.deepEqual(await closedCode, {code: 4000, reason: "bye"})

        const wsNoCode = await openWs(`ws://${proxyOrigin}/app/chrome/devtools/browser`, undefined, {authorization: bearer})
        const closedNoCode = waitClosed(wsNoCode)
        wsNoCode.send(JSON.stringify({id: 2, method: "Test.closeNoCode"}))
        assert.equal((await closedNoCode).code, 1005)

        const wsTerm = await openWs(`ws://${proxyOrigin}/app/chrome/devtools/browser`, undefined, {authorization: bearer})
        const closedTerm = waitClosed(wsTerm)
        wsTerm.send(JSON.stringify({id: 3, method: "Test.terminate"}))
        assert.equal((await closedTerm).code, 1006)
    })

    it("closes the upstream Chrome connection when the client disconnects", async () => {
        const ws = await openWs(`ws://${proxyOrigin}/app/chrome/devtools/browser`, undefined, {authorization: bearer})
        await waitFor(() => upstreamSockets.length === 1)
        const [upstream] = upstreamSockets
        assert.ok(upstream)
        const upstreamClosed = waitClosed(upstream)
        ws.close(1000, "done")
        assert.deepEqual(await upstreamClosed, {code: 1000, reason: "done"})
    })

    it("passes a ping on to Chrome, which answers it", async () => {
        const ws = await openWs(`ws://${proxyOrigin}/app/chrome/devtools/browser`, undefined, {authorization: bearer})
        try {
            await waitFor(() => upstreamSockets.length === 1)
            const pinged = new Promise<string>(resolve => upstreamSockets[0]!.once("ping", data => resolve(data.toString())))
            const ponged = new Promise<string>(resolve => ws.once("pong", data => resolve(data.toString())))
            ws.ping("hello")
            assert.equal(await pinged, "hello")
            assert.equal(await ponged, "hello")
        } finally {
            ws.close()
        }
    })

    it("answers a client that ends its side right after a frame", async () => {
        const socket = await socketOf(`http://${proxyOrigin}/app/chrome/devtools/browser`, `v1.wayuse, ticket.${tickets.issue()}`)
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
        const ws = await openWs(`ws://${proxyOrigin}/app/chrome/devtools/browser`, undefined, {authorization: bearer})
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
