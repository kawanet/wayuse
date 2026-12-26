// A Chrome for the tests that echoes devtools frames, with the devtools proxy in front of it.

import http from "node:http"
import type net from "node:net"
import {WebSocket, WebSocketServer} from "ws"
import {generateKeyPair, signJwt} from "../jwt/jwt-sign.ts"
import {type AuthOptions, parsePublicKey} from "../jwt/jwt-verify.ts"
import {type AuthTickets, createAuthTickets} from "../server/auth/auth-ticket.ts"
import {createDevtoolsProxy} from "../server/chrome/devtools-proxy.ts"

export interface FakeChrome {
    auth: AuthOptions
    tickets: AuthTickets
    /** The Authorization header the proxy accepts. */
    bearer: string
    /** The host and port of the proxy. */
    proxyOrigin: string
    /** The connections Chrome holds. */
    wss: WebSocketServer
    /** The access log of the proxy. */
    lines: string[]
    browserId: string
    versionStatus: number
    versionDelayMsec: number
    rejectUpgrade: boolean
    upstreamRequests: http.IncomingMessage[]
    upstreamSockets: WebSocket[]
    /** Sets back what a test has changed. */
    reset(): void
    close(): Promise<void>
}

export const waitFor = async (predicate: () => boolean, timeoutMsec = 2000) => {
    const until = Date.now() + timeoutMsec
    while (!predicate() && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 10))
}

export const createFakeChrome = async (): Promise<FakeChrome> => {
    const pair = generateKeyPair()
    const auth = {publicKey: parsePublicKey(pair.publicKey), audience: "wayuse"}
    const tickets = createAuthTickets()

    const wss = new WebSocketServer({noServer: true})
    wss.on("connection", (ws, req) => {
        chrome.upstreamRequests.push(req)
        chrome.upstreamSockets.push(ws)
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
            ws.send(JSON.stringify({id: message.id, result: {echo: message.method, browserId: chrome.browserId}}))
        })
    })

    const chromeHttp = http.createServer((req, res) => {
        if (req.url !== "/json/version") {
            res.writeHead(404).end()
            return
        }
        const respond = () => {
            if (res.destroyed) return
            if (chrome.versionStatus !== 200) {
                res.writeHead(chrome.versionStatus).end("error")
                return
            }
            const body = JSON.stringify({webSocketDebuggerUrl: `ws://127.0.0.1:${chromePort}/devtools/browser/${chrome.browserId}`})
            res.writeHead(200, {"content-type": "application/json"}).end(body)
        }
        if (chrome.versionDelayMsec) setTimeout(respond, chrome.versionDelayMsec)
        else respond()
    })

    chromeHttp.on("upgrade", (req, socket, head) => {
        if (chrome.rejectUpgrade || req.url !== `/devtools/browser/${chrome.browserId}`) {
            socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n")
            return
        }
        wss.handleUpgrade(req, socket, head, ws => wss.emit("connection", ws, req))
    })

    await new Promise<void>(resolve => chromeHttp.listen(0, "127.0.0.1", resolve))
    const chromePort = (chromeHttp.address() as net.AddressInfo).port

    const proxy = createDevtoolsProxy({
        auth,
        tickets,
        cdpOrigin: `http://127.0.0.1:${chromePort}`,
        log: line => chrome.lines.push(line),
        connectTimeoutMsec: 500,
    })
    const proxyServer = http.createServer().on("upgrade", proxy)
    await new Promise<void>(resolve => proxyServer.listen(0, "127.0.0.1", resolve))

    const chrome: FakeChrome = {
        auth,
        tickets,
        bearer: `Bearer ${signJwt({aud: "wayuse", sub: "alice"}, pair.privateKey)}`,
        proxyOrigin: `127.0.0.1:${(proxyServer.address() as net.AddressInfo).port}`,
        wss,
        lines: [],
        browserId: "first-id",
        versionStatus: 200,
        versionDelayMsec: 0,
        rejectUpgrade: false,
        upstreamRequests: [],
        upstreamSockets: [],
        reset: () => {
            chrome.browserId = "first-id"
            chrome.versionStatus = 200
            chrome.versionDelayMsec = 0
            chrome.rejectUpgrade = false
            chrome.upstreamRequests = []
            chrome.upstreamSockets = []
            chrome.lines = []
        },
        close: async () => {
            for (const ws of wss.clients) ws.terminate()
            proxyServer.closeAllConnections()
            chromeHttp.closeAllConnections()
            await new Promise(resolve => proxyServer.close(resolve))
            await new Promise(resolve => chromeHttp.close(resolve))
        },
    }
    return chrome
}
