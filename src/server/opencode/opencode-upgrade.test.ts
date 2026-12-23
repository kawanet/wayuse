import assert from "node:assert/strict"
import http from "node:http"
import type {AddressInfo} from "node:net"
import {after, before, describe, it} from "node:test"
import {resolveConfig} from "../../build/config.ts"
import {generateKeyPair} from "../../jwt/jwt-sign.ts"
import {parsePublicKey} from "../../jwt/jwt-verify.ts"
import {type FakeOpencode, TICKET, createFakeOpencode} from "../../test-utils/fake-opencode.ts"
import {connect, statusOf} from "../../test-utils/ws-client.ts"
import {createAuthTickets} from "../auth/auth-ticket.ts"
import {createUpgradeHandler} from "../upgrade.ts"

const TITLE = "server/opencode/opencode-upgrade.test.ts"

const waitFor = async (predicate: () => boolean, timeoutMsec = 2000) => {
    const until = Date.now() + timeoutMsec
    while (!predicate() && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 10))
}

describe(TITLE, () => {
    const auth = {publicKey: parsePublicKey(generateKeyPair().publicKey), audience: "wayuse"}
    const lines: string[] = []
    const servers: http.Server[] = []
    let opencode: FakeOpencode
    let origin: string

    const listen = async (opencodeOrigin: string, apps: {opencode?: {}} = {opencode: {}}) => {
        const config = resolveConfig({apps}, "wayuse.config.ts")
        const handler = await createUpgradeHandler({config, auth, tickets: createAuthTickets(), vncPort: () => 9, opencodeOrigin, log: line => lines.push(line)})
        const server = http.createServer().on("upgrade", handler)
        servers.push(server)
        await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
        return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    }

    before(async () => {
        opencode = await createFakeOpencode()
        origin = await listen(opencode.origin)
    })

    after(async () => {
        await opencode.close()
        for (const server of servers) server.close()
    })

    it("relays a WebSocket both ways, and logs its end without the ticket", async () => {
        const ws = await connect(`${origin.replace("http", "ws")}/x/opencode/api/pty/1/connect?ticket=${TICKET}`, [])
        const answer = new Promise(resolve => ws.addEventListener("message", event => resolve(event.data), {once: true}))
        ws.send("hello")
        assert.equal(await answer, "echo hello")
        assert.equal(opencode.requests.at(-1)!.url, `/api/pty/1/connect?ticket=${TICKET}`)

        ws.close()
        await waitFor(() => lines.some(line => line.includes("closed")))
        assert.match(lines.join("\n"), /^opencode \/api\/pty\/1\/connect closed \d+ bytes /m)
        assert.ok(!lines.join("\n").includes(TICKET))
    })

    it("refuses what opencode refuses, with its status", async () => {
        assert.equal(await statusOf(`${origin}/x/opencode/api/pty/1/connect?ticket=wrong`), 403)
    })

    it("answers 503 while opencode is down", async () => {
        assert.equal(await statusOf(`${await listen("http://127.0.0.1:9")}/x/opencode/api/pty/1/connect`), 503)
    })

    it("relays nothing in an image without opencode", async () => {
        const asked = opencode.requests.length
        assert.equal(await statusOf(`${await listen(opencode.origin, {})}/x/opencode/api/pty/1/connect?ticket=${TICKET}`), 404)
        assert.equal(opencode.requests.length, asked)
    })
})
