// An opencode for the tests: the few of its routes that the server's own code depends on, and an echo of anything else.

import http, {type IncomingMessage} from "node:http"
import type {AddressInfo} from "node:net"
import {gzipSync} from "node:zlib"
import {WebSocketServer} from "ws"

export const PASSWORD = "test-password"
export const TICKET = "test-ticket"
export const GZIPPED = gzipSync("compressed")

export interface FakeOpencode {
    origin: string
    /** What it was asked, the oldest first. */
    requests: IncomingMessage[]
    /** The event streams that are open now. */
    streams: Set<http.ServerResponse>
    close(): Promise<void>
}

const textOf = async (req: IncomingMessage): Promise<string> => {
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(chunk)
    return Buffer.concat(chunks).toString()
}

export const createFakeOpencode = async (): Promise<FakeOpencode> => {
    const requests: IncomingMessage[] = []
    const streams = new Set<http.ServerResponse>()
    const wss = new WebSocketServer({noServer: true})

    const server = http.createServer(async (req, res) => {
        requests.push(req)
        const allowed = req.headers.authorization === `Basic ${btoa(`opencode:${PASSWORD}`)}`
        const path = req.url!.split("?")[0]

        if (path === "/api/event") {
            streams.add(res)
            res.on("close", () => streams.delete(res))
            res.writeHead(200, {"content-type": "text/event-stream"})
            return res.write("data: first\n\n")
        }
        if (path === "/style.css") return res.writeHead(200, {"content-type": "text/css", "content-encoding": "gzip", "set-cookie": ["a=1", "b=2"]}).end(GZIPPED)
        if (path === "/cached.js") return res.writeHead(304, {etag: `"1"`}).end()
        if (path === "/private") return res.writeHead(401).end("private")
        if (path?.startsWith("/api/") && !allowed) return res.writeHead(401, {"www-authenticate": `Basic realm="Secure Area"`}).end("{}")
        if (path === "/api/pair") return res.writeHead(200, {"content-type": "application/json"}).end(JSON.stringify({code: "test-code", expires_in: 300, more: true}))
        res.writeHead(200, {"content-type": "application/json"}).end(JSON.stringify({method: req.method, url: req.url, body: await textOf(req)}))
    })

    server.on("upgrade", (req, socket, head) => {
        requests.push(req)
        if (!req.url!.includes(TICKET)) return socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n")
        wss.handleUpgrade(req, socket, head, ws => ws.on("message", data => ws.send(`echo ${data}`)))
    })

    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))

    return {
        origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        requests,
        streams,
        close: () => {
            for (const ws of wss.clients) ws.terminate()
            server.closeAllConnections()
            return new Promise(resolve => server.close(() => resolve()))
        },
    }
}
