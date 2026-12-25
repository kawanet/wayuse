// An opencode for the tests: the one route that the server's own code depends on.

import http, {type IncomingMessage} from "node:http"
import type {AddressInfo} from "node:net"

export const PASSWORD = "test-password"

export interface FakeOpencode {
    origin: string
    /** What it was asked, the oldest first. */
    requests: IncomingMessage[]
    close(): Promise<void>
}

export const createFakeOpencode = async (): Promise<FakeOpencode> => {
    const requests: IncomingMessage[] = []

    const server = http.createServer((req, res) => {
        requests.push(req)
        const allowed = req.headers.authorization === `Basic ${btoa(`opencode:${PASSWORD}`)}`
        const path = req.url!.split("?")[0]

        if (!allowed) return res.writeHead(401, {"www-authenticate": `Basic realm="Secure Area"`}).end("{}")
        if (path === "/api/pair") return res.writeHead(200, {"content-type": "application/json"}).end(JSON.stringify({code: "test-code", expires_in: 300, more: true}))
        res.writeHead(404).end()
    })

    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))

    return {
        origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        requests,
        close: () => {
            server.closeAllConnections()
            return new Promise(resolve => server.close(() => resolve()))
        },
    }
}
