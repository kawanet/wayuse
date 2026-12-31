import assert from "node:assert/strict"
import {spawn} from "node:child_process"
import {once} from "node:events"
import http from "node:http"
import net from "node:net"
import {after, before, describe, it} from "node:test"
import {WebSocketServer} from "ws"
import {resolveConfig} from "../build/config.ts"
import {generateKeyPair, signJwt} from "../jwt/jwt-sign.ts"
import {parsePublicKey} from "../jwt/jwt-verify.ts"
import {connect, socketOf, statusOf, upgradeOf} from "../test-utils/ws-client.ts"
import {createAuthTickets} from "./auth/auth-ticket.ts"
import {createUpgradeHandler} from "./upgrade.ts"

const TITLE = "server/upgrade.test.ts"

describe(TITLE, () => {
    const pair = generateKeyPair()
    const auth = {publicKey: parsePublicKey(pair.publicKey), audience: "custom"}
    const bearer = `Bearer ${signJwt({aud: auth.audience, sub: "alice"}, pair.privateKey)}`
    const tickets = createAuthTickets()
    const config = resolveConfig({apps: {chrome: {}}, auth: {audience: auth.audience}, terminal: {exec: {}, run: {check: {command: "true"}}}}, "wayuse.config.ts")
    const lines: string[] = []
    // A wayvnc that never speaks, so nothing but the pings reaches the WebSocket.
    const wayvnc = net.createServer()
    // A fake Chrome CDP endpoint that never speaks, for upgrade and keep-alive checks.
    const chromeWss = new WebSocketServer({noServer: true})
    let chrome: http.Server
    let server: http.Server
    let origin: string

    before(async () => {
        await new Promise<void>(resolve => wayvnc.listen(0, "127.0.0.1", resolve))
        const vncPort = () => (wayvnc.address() as net.AddressInfo).port

        chrome = http.createServer((req, res) => {
            if (req.url !== "/json/version") return void res.writeHead(404).end()
            const {port} = chrome.address() as net.AddressInfo
            res.writeHead(200, {"content-type": "application/json"}).end(JSON.stringify({webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/browser/test`}))
        }).on("upgrade", (req, socket, head) => {
            chromeWss.handleUpgrade(req, socket, head, ws => chromeWss.emit("connection", ws, req))
        })
        await new Promise<void>(resolve => chrome.listen(0, "127.0.0.1", resolve))
        const cdpOrigin = `http://127.0.0.1:${(chrome.address() as net.AddressInfo).port}`

        // A ping every 50 ms rather than every 30 s, so a test waits 100 ms at most.
        server = http.createServer().on("upgrade", await createUpgradeHandler({config, auth, tickets, vncPort, cdpOrigin, log: line => lines.push(line), keepAliveMsec: 50}))
        await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
        origin = `127.0.0.1:${(server.address() as net.AddressInfo).port}`
    })

    after(async () => {
        for (const ws of chromeWss.clients) ws.terminate()
        server.closeAllConnections()
        chrome.closeAllConnections()
        await new Promise(resolve => server.close(resolve))
        await new Promise(resolve => chrome.close(resolve))
        await new Promise(resolve => wayvnc.close(resolve))
    })

    for (const path of ["/exec", "/run", "/wayvnc/HEADLESS-1", "/app/chrome/devtools/browser", "/app/chrome/inspect"]) {
        it(`accepts a Bearer token or a ticket at ${path}, never both`, async () => {
            const url = `http://${origin}${path}`
            const protocols = `v1.wayuse, ticket.${tickets.issue()}`
            const wrongAudience = signJwt({aud: "wayuse", sub: "alice"}, pair.privateKey)
            assert.equal(await statusOf(url, undefined, `Bearer ${wrongAudience}`), 401)
            assert.equal(await statusOf(url, protocols, bearer), 400)
            assert.equal(await statusOf(url, protocols, "Basic proxy"), 101)
            assert.equal(await statusOf(url, protocols), 403)
            assert.equal(await statusOf(url, "unsupported", bearer), 400)
            assert.equal(await statusOf(url, "v1.wayuse", bearer), 101)
            assert.equal(await statusOf(url, undefined, bearer), 101)
            const res = await new Promise<http.IncomingMessage>((resolve, reject) =>
                upgradeOf(url, undefined, "Bearer invalid").on("response", resolve).on("error", reject))
            res.resume()
            assert.equal(res.statusCode, 401)
            assert.equal(res.headers["www-authenticate"], "Bearer")
        })
    }

    for (const exec of [false, true]) for (const run of [false, true]) for (const ssh of [false, true]) {
        it(`routes terminal requests independently (exec=${exec}, run=${run}, ssh=${ssh})`, async () => {
            const sshd = () => spawn(process.execPath, ["-e", "process.stdin.resume()"], {stdio: ["pipe", "pipe", "inherit"]})
            const terminal = {...(exec && {exec: {}}), ...(ssh && {ssh: {}}), ...(run && {run: {check: {command: "true"}}})}
            const config = resolveConfig({terminal}, "wayuse.config.ts")
            const handler = await createUpgradeHandler({config, auth, tickets, vncPort: () => 9, sshd, log: () => 0})
            const other = http.createServer().on("upgrade", handler)
            await new Promise<void>(resolve => other.listen(0, "127.0.0.1", resolve))
            try {
                const url = `http://127.0.0.1:${(other.address() as net.AddressInfo).port}`
                assert.equal(await statusOf(`${url}/exec`, undefined, bearer), exec ? 101 : 404)
                assert.equal(await statusOf(`${url}/run`, undefined, bearer), run ? 101 : 404)
                assert.equal(await statusOf(`${url}/ssh`), ssh ? 101 : 404)
            } finally {
                other.close()
            }
        })
    }

    it("passes only binary SSH to a fixed sshd and stops it on disconnect", async t => {
        const child = spawn(process.execPath, ["-e", "process.stdin.pipe(process.stdout)"], {stdio: ["pipe", "pipe", "inherit"]})
        t.after(() => child.kill())
        const closed = once(child, "close")
        const started: string[][] = []
        const sshd = (args: string[]) => {
            started.push(args)
            return child
        }
        const config = resolveConfig({user: {name: "node"}, terminal: {ssh: {}}}, "wayuse.config.ts")
        const handler = await createUpgradeHandler({config, auth, tickets, vncPort: () => 9, sshd, log: () => 0})
        const other = http.createServer().on("upgrade", handler)
        await new Promise<void>(resolve => other.listen(0, "127.0.0.1", resolve))
        t.after(() => other.close())
        const url = `http://127.0.0.1:${(other.address() as net.AddressInfo).port}/ssh`
        const ticket = tickets.issue()
        assert.equal(await statusOf(url, `v1.wayuse, ticket.${ticket}`), 400)
        assert.equal(tickets.take(ticket), true)
        assert.equal(started.length, 0)

        const ws = await connect(url, [])
        const [args] = started
        assert.ok(args)
        assert.deepEqual(args.slice(0, 5), ["-i", "-e", "-f", "/dev/null", "-h"])
        assert.ok(args.includes("AllowUsers=node"))
        assert.ok(args.includes("AuthenticationMethods=publickey"))
        assert.ok(args.includes("AuthorizedKeysFile=.ssh/authorized_keys /opt/wayuse/config/authorized_keys /etc/xdg/wayuse/ssh/authorized_keys"))
        assert.ok(args.includes("Subsystem=sftp internal-sftp"))
        assert.ok(!args.some(arg => arg.startsWith("ForceCommand=")))
        const bytes = Buffer.from([0, 1, 255, 13, 10])
        const message = once(ws, "message")
        ws.send(bytes)
        assert.deepEqual(Buffer.from((await message)[0].data), bytes)
        const close = once(ws, "close")
        ws.send(JSON.stringify({command: ["whoami"]}))
        assert.equal((await close)[0].code, 1003)
        await closed
    })

    it("gives sshd the session script with inheritContext", async () => {
        const started: string[][] = []
        const sshd = (args: string[]) => {
            started.push(args)
            return spawn(process.execPath, ["-e", "process.stdin.resume()"], {stdio: ["pipe", "pipe", "inherit"]})
        }
        const config = resolveConfig({auth: false, terminal: {ssh: {inheritContext: true}}}, "wayuse.config.ts")
        const handler = await createUpgradeHandler({config, auth, tickets, vncPort: () => 9, sshd, log: () => 0})
        const other = http.createServer().on("upgrade", handler)
        await new Promise<void>(resolve => other.listen(0, "127.0.0.1", resolve))
        try {
            const {port} = other.address() as net.AddressInfo
            assert.equal(await statusOf(`http://127.0.0.1:${port}/ssh`), 101)
            const [args] = started
            assert.ok(args)
            assert.ok(args.includes(`ForceCommand=/opt/wayuse/bin/ssh-session.sh ${process.pid}`))
            assert.ok(args.includes("Subsystem=sftp /usr/lib/openssh/sftp-server"))
        } finally {
            other.close()
        }
    })

    it("allows only SSH when auth is false and SSH is enabled", async () => {
        const sshd = () => spawn(process.execPath, ["-e", "process.stdin.resume()"], {stdio: ["pipe", "pipe", "inherit"]})
        const config = resolveConfig({apps: {chrome: {}}, auth: false, terminal: {ssh: {}}}, "wayuse.config.ts")
        const handler = await createUpgradeHandler({config, auth, tickets, vncPort: () => 9, sshd, log: () => 0})
        const other = http.createServer().on("upgrade", handler)
        await new Promise<void>(resolve => other.listen(0, "127.0.0.1", resolve))
        try {
            const {port} = other.address() as net.AddressInfo
            assert.equal(await statusOf(`http://127.0.0.1:${port}/ssh`), 101)
            for (const path of ["/ssh/", "/ssh?command=id", "/exec", "/run", "/wayvnc/HEADLESS-1", "/app/chrome/devtools/browser", "/app/chrome/inspect"]) {
                const url = `http://127.0.0.1:${port}${path}`
                assert.equal(await statusOf(url), 404)
                assert.equal(await statusOf(url, undefined, bearer), 404)
                assert.equal(await statusOf(url, `v1.wayuse, ticket.${tickets.issue()}`), 404)
            }
        } finally {
            other.close()
        }
    })

    it("has no WebSocket under /app/chrome/ in an image without Chrome", async () => {
        const noChrome = resolveConfig({auth: {audience: auth.audience}}, "wayuse.config.ts")
        const other = http.createServer().on("upgrade", await createUpgradeHandler({config: noChrome, auth, tickets, vncPort: () => 9, log: () => 0}))
        await new Promise<void>(resolve => other.listen(0, "127.0.0.1", resolve))
        try {
            const {port} = other.address() as net.AddressInfo
            const ticket = tickets.issue()
            for (const path of ["/app/chrome/devtools/browser", "/app/chrome/inspect"]) {
                assert.equal(await statusOf(`http://127.0.0.1:${port}${path}`, `v1.wayuse, ticket.${ticket}`), 404)
                assert.equal(await statusOf(`http://127.0.0.1:${port}${path}`, undefined, bearer), 404)
            }
            assert.equal(tickets.take(ticket), true)
        } finally {
            other.close()
        }
    })

    it("has no /wayvnc/HEADLESS-1 in an image without a screen", async () => {
        const noScreen = resolveConfig({screen: {outputs: 0}}, "wayuse.config.ts")
        const other = http.createServer().on("upgrade", await createUpgradeHandler({config: noScreen, auth, tickets, vncPort: () => 9, log: () => 0}))
        await new Promise<void>(resolve => other.listen(0, "127.0.0.1", resolve))
        try {
            const {port} = other.address() as net.AddressInfo
            assert.equal(await statusOf(`http://127.0.0.1:${port}/wayvnc/HEADLESS-1`, undefined, bearer), 404)
        } finally {
            other.close()
        }
    })

    it("answers 404 for unknown paths and leaves the ticket unused", async () => {
        const ticket = tickets.issue()
        for (const path of ["/", "/nosuch", "/ssh", "/exec/", "/run/", "/wayvnc", "/app/chrome/devtools/browser/", "/app/chrome/devtools/page/1", "/app/chrome/inspect/"]) {
            assert.equal(await statusOf(`http://${origin}${path}`, `v1.wayuse, ticket.${ticket}`), 404, path)
        }
        const socket = await socketOf(`http://${origin}/exec`, `v1.wayuse, ticket.${ticket}`)
        socket.destroy()
    })

    it("pings a WebSocket at /exec that carries nothing", async () => {
        const socket = await socketOf(`http://${origin}/exec`, `v1.wayuse, ticket.${tickets.issue()}`)
        const ping = await new Promise<Buffer>(resolve => socket.once("data", resolve))
        // A ping with nothing in it, unmasked as the server's frames are.
        assert.deepEqual(ping, Buffer.from([0x89, 0x00]))
        socket.destroy()
    })

    it("closes a WebSocket at /exec that answers no ping", async () => {
        const socket = await socketOf(`http://${origin}/exec`, `v1.wayuse, ticket.${tickets.issue()}`)
        socket.resume()
        await new Promise(resolve => socket.once("close", resolve))
    })

    it("pings a WebSocket to a wayvnc that carries nothing", async () => {
        const socket = await socketOf(`http://${origin}/wayvnc/HEADLESS-1`, `v1.wayuse, ticket.${tickets.issue()}`)
        const ping = await new Promise<Buffer>(resolve => socket.once("data", resolve))
        assert.deepEqual(ping, Buffer.from([0x89, 0x00]))
        socket.destroy()
    })

    it("closes a WebSocket to a wayvnc that answers no ping, and logs the end of the relay", async () => {
        const socket = await socketOf(`http://${origin}/wayvnc/HEADLESS-2`, `v1.wayuse, ticket.${tickets.issue()}`)
        socket.resume()
        await new Promise(resolve => socket.once("close", resolve))

        const until = Date.now() + 2000
        while (!lines.some(line => line.startsWith("wayvnc HEADLESS-2 closed")) && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 12))
        assert.match(lines.join("\n"), /^wayvnc HEADLESS-2 closed /m)
    })
})
