import assert from "node:assert/strict"
import http from "node:http"
import type net from "node:net"
import {after, before, describe, it} from "node:test"
import {ApiError, createClient} from "../../api/api-client.ts"
import {createFakeServer} from "../../test-utils/fake-server.ts"
import {type FakeWayvnc, createFakeWayvnc} from "../../test-utils/fake-wayvnc.ts"
import {connect, statusOf} from "../../test-utils/ws-client.ts"
import {createAuthTickets} from "../auth/auth-ticket.ts"
import {createWayvncProxy} from "./wayvnc-proxy.ts"

const TITLE = "server/wayvnc/wayvnc-proxy.test.ts"

const nextMessage = (ws: WebSocket) => new Promise<Buffer>(resolve => {
    ws.addEventListener("message", event => resolve(Buffer.from(event.data as ArrayBuffer)), {once: true})
})

describe(TITLE, () => {
    // The relay as the server mounts it, between a real WebSocket and a wayvnc that only shakes hands.
    describe("over a WebSocket", () => {
        const tickets = createAuthTickets()
        const lines: string[] = []
        let wayvnc: FakeWayvnc
        let server: http.Server
        let origin: string
        let httpOrigin: string
        let vncPort: number

        before(async () => {
            wayvnc = await createFakeWayvnc()
            vncPort = wayvnc.port
            server = http.createServer().on("upgrade", createWayvncProxy({auth: {audience: "wayuse"}, tickets, vncPort: () => vncPort, log: line => lines.push(line)}))
            await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
            const {port} = server.address() as net.AddressInfo
            origin = `ws://127.0.0.1:${port}`
            httpOrigin = `http://127.0.0.1:${port}`
        })

        after(async () => {
            server.closeAllConnections()
            await new Promise(resolve => server.close(resolve))
            await wayvnc.close()
        })

        it("relays both ways between the WebSocket and the wayvnc of the screen", async () => {
            const ws = await connect(`${origin}/wayvnc/HEADLESS-1`, ["v1.wayuse", `ticket.${tickets.issue()}`])
            assert.equal(ws.protocol, "v1.wayuse")

            // wayvnc speaks first, and its greeting comes through as a binary message.
            assert.equal((await nextMessage(ws)).toString(), "RFB 003.008\n")

            ws.send(Buffer.from("RFB 003.008\n"))
            assert.deepEqual([...await nextMessage(ws)], [1, 1])

            ws.close()
            await wayvnc.received()
        })

        it("answers with the version and not the ticket, whichever is offered first", async () => {
            const ws = await connect(`${origin}/wayvnc/HEADLESS-1`, [`ticket.${tickets.issue()}`, "v1.wayuse"])
            ws.close()
            assert.equal(ws.protocol, "v1.wayuse")
        })

        it("refuses a ticket that was used, one it never issued, and none", async () => {
            const used = tickets.issue()
            const ws = await connect(`${origin}/wayvnc/HEADLESS-1`, ["v1.wayuse", `ticket.${used}`])
            ws.close()

            assert.equal(await statusOf(`${httpOrigin}/wayvnc/HEADLESS-1`, `v1.wayuse, ticket.${used}`), 403)
            assert.equal(await statusOf(`${httpOrigin}/wayvnc/HEADLESS-1`, "v1.wayuse, ticket.00000000-0000-0000-0000-000000000000"), 403)
            assert.equal(await statusOf(`${httpOrigin}/wayvnc/HEADLESS-1`, "v1.wayuse"), 401)
        })

        // The ticket stands in for the token, which opens any screen: the path decides which one, once.
        it("takes a ticket for whichever screen the path names, and only once", async () => {
            const ticket = tickets.issue()
            const ws = await connect(`${origin}/wayvnc/HEADLESS-2`, ["v1.wayuse", `ticket.${ticket}`])
            ws.close()

            assert.equal(await statusOf(`${httpOrigin}/wayvnc/HEADLESS-3`, `v1.wayuse, ticket.${ticket}`), 403)
        })

        // 5900 + n is another service's port for a number no image has: Chrome's own CDP, on 9222, is 5900 + 3322.
        // A number past the ports themselves made net.connect() throw where nothing was there to catch it.
        it("refuses a screen beyond the most an image may have, and leaves the ticket unused", async () => {
            const ticket = tickets.issue()
            for (const path of ["HEADLESS-3322", "HEADLESS-70000", "HEADLESS-0", "HEADLESS-9"]) {
                assert.equal(await statusOf(`${httpOrigin}/wayvnc/${path}`, `v1.wayuse, ticket.${ticket}`), 404, path)
            }

            // The screen was the one refused, not the ticket, which is still there to open a screen that may exist.
            const ws = await connect(`${origin}/wayvnc/HEADLESS-1`, ["v1.wayuse", `ticket.${ticket}`])
            ws.close()
        })

        it("refuses a client of another version, and any other path", async () => {
            assert.equal(await statusOf(`${httpOrigin}/wayvnc/HEADLESS-1`, `v2.wayuse, ticket.${tickets.issue()}`), 400)
            assert.equal(await statusOf(`${httpOrigin}/wayvnc/HEADLESS-1`), 401)
            assert.equal(await statusOf(`${httpOrigin}/slot/HEADLESS-1`, `v1.wayuse, ticket.${tickets.issue()}`), 404)

            // The number is read one way alone, as /slot/HEADLESS-01 reads it: there is no second name for a screen.
            assert.equal(await statusOf(`${httpOrigin}/wayvnc/HEADLESS-01`, `v1.wayuse, ticket.${tickets.issue()}`), 404)
        })

        it("refuses while the wayvnc cannot be reached, and logs why", async () => {
            const closed = await createFakeWayvnc()
            await closed.close()
            vncPort = closed.port
            await assert.rejects(connect(`${origin}/wayvnc/HEADLESS-1`, ["v1.wayuse", `ticket.${tickets.issue()}`]), /refused/)
            vncPort = wayvnc.port
            assert.match(lines.join("\n"), /^wayvnc HEADLESS-1 .*ECONNREFUSED/m)
        })
    })

    it("takes the ticket a client asks for, at the WebSocket's URL beside the server's", async () => {
        const tickets = createAuthTickets()
        const server = createFakeServer({tickets})

        const client = createClient({url: "http://wayuse.test/", token: server.jwt, fetch: server.fetch})
        const {protocols, expires_in: expiresIn} = await client.createAuthTicket()
        assert.equal(expiresIn, 30)
        assert.equal(protocols.length, 2)
        const [name, offered = ""] = protocols
        assert.equal(name, "v1.wayuse")
        assert.match(offered, /^ticket\.[0-9a-f-]{36}$/)
        assert.equal(tickets.take(offered.slice("ticket.".length)), true)
        assert.equal(client.wsUrlOf("wayvnc/HEADLESS-2"), "ws://wayuse.test/wayvnc/HEADLESS-2")

        // Behind a reverse proxy the prefix and the scheme follow the server's URL.
        const prefixed = createClient({
            url: "https://wayuse.test/some/prefix/", token: server.jwt,
            fetch: (input, init) => server.fetch(new URL(input.pathname.replace("/some/prefix", ""), input), init),
        })
        assert.equal(prefixed.wsUrlOf("wayvnc/HEADLESS-1"), "wss://wayuse.test/some/prefix/wayvnc/HEADLESS-1")
        assert.equal(prefixed.wsUrlOf("app/chrome/tab/"), "wss://wayuse.test/some/prefix/app/chrome/tab/")

        // A path of its own would leave that prefix, or the server altogether, without saying so.
        for (const path of ["/wayvnc/HEADLESS-1", "wss://wayuse.test/wayvnc/HEADLESS-1", "../wayvnc/HEADLESS-1", "wayvnc/HEADLESS-1?token=x", ""]) {
            assert.throws(() => prefixed.wsUrlOf(path), (error: unknown) => error instanceof ApiError && error.status === 400, path)
        }
    })
})
