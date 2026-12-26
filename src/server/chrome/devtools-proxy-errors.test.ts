import assert from "node:assert/strict"
import http from "node:http"
import net from "node:net"
import {after, before, beforeEach, describe, it} from "node:test"
import {WebSocket, WebSocketServer} from "ws"
import {generateKeyPair, signJwt} from "../../jwt/jwt-sign.ts"
import {parsePublicKey} from "../../jwt/jwt-verify.ts"
import {statusOf} from "../../test-utils/ws-client.ts"
import {createAuthTickets} from "../auth/auth-ticket.ts"
import {createDevtoolsProxy} from "./devtools-proxy.ts"

const TITLE = "server/chrome/devtools-proxy-errors.test.ts"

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

    it("answers 503 when /json/version fails or Chrome refuses the upgrade", async () => {
        versionStatus = 500
        assert.equal(await statusOf(`http://${proxyOrigin}/app/chrome/devtools/browser`, undefined, bearer), 503)

        versionStatus = 200
        rejectUpgrade = true
        assert.equal(await statusOf(`http://${proxyOrigin}/app/chrome/devtools/browser`, undefined, bearer), 503)
    })

    it("answers 503 when Chrome is not listening", async () => {
        const closed = http.createServer()
        await new Promise<void>(resolve => closed.listen(0, "127.0.0.1", resolve))
        const deadPort = (closed.address() as net.AddressInfo).port
        await new Promise(resolve => closed.close(resolve))

        const dead = http.createServer().on("upgrade", createDevtoolsProxy({
            auth,
            tickets,
            cdpOrigin: `http://127.0.0.1:${deadPort}`,
            log: () => 0,
        }))
        await new Promise<void>(resolve => dead.listen(0, "127.0.0.1", resolve))
        try {
            const {port} = dead.address() as net.AddressInfo
            assert.equal(await statusOf(`http://127.0.0.1:${port}/app/chrome/devtools/browser`, undefined, bearer), 503)
        } finally {
            dead.close()
        }
    })

    it("does not leave an upstream Chrome socket open if the client drops before upgrade", async () => {
        versionDelayMsec = 100
        const req = http.get(`http://${proxyOrigin}/app/chrome/devtools/browser`, {
            headers: {
                connection: "Upgrade",
                upgrade: "websocket",
                "sec-websocket-version": "13",
                "sec-websocket-key": Buffer.from("0123456789abcdef").toString("base64"),
                authorization: bearer,
            },
        })
        req.on("error", () => undefined)
        await new Promise(resolve => setTimeout(resolve, 20))
        req.destroy()
        await new Promise(resolve => setTimeout(resolve, 180))
        assert.equal(upstreamSockets.length, 0)
    })

    it("answers 400 to a handshake without a key, and opens no connection to Chrome", async () => {
        const status = await new Promise<number>((resolve, reject) => {
            http.get(`http://${proxyOrigin}/app/chrome/devtools/browser`, {
                headers: {
                    connection: "Upgrade",
                    upgrade: "websocket",
                    "sec-websocket-version": "13",
                    authorization: bearer,
                },
            }).on("response", res => {
                res.resume()
                resolve(res.statusCode ?? 0)
            }).on("error", reject)
        })
        assert.equal(status, 400)
        await waitFor(() => chromeWss.clients.size === 0)
        assert.equal(chromeWss.clients.size, 0)
    })

    it("answers 400 to a handshake of another version", async () => {
        const status = await new Promise<number>((resolve, reject) => {
            http.get(`http://${proxyOrigin}/app/chrome/devtools/browser`, {
                headers: {
                    connection: "Upgrade",
                    upgrade: "websocket",
                    "sec-websocket-version": "8",
                    "sec-websocket-key": Buffer.from("0123456789abcdef").toString("base64"),
                    authorization: bearer,
                },
            }).on("response", res => {
                res.resume()
                resolve(res.statusCode ?? 0)
            }).on("error", reject)
        })
        assert.equal(status, 400)
        assert.equal(upstreamRequests.length, 0)
    })
})
