import assert from "node:assert/strict"
import {once} from "node:events"
import {mkdir, mkdtemp, rm, writeFile} from "node:fs/promises"
import http from "node:http"
import type net from "node:net"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {PassThrough, Writable} from "node:stream"
import {describe, it} from "node:test"
import {WebSocketServer} from "ws"
import {runCLI} from "../cli.ts"

const TITLE = "client/ssh/cli-ssh-proxy.test.ts"

const pipes = () => ({stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough()})

describe(TITLE, () => {
    it("takes only the URL from a profile and relays binary data unchanged", async t => {
        const config = await mkdtemp(join(tmpdir(), "wayuse-ssh-"))
        t.after(() => rm(config, {recursive: true, force: true}))
        const wss = new WebSocketServer({host: "127.0.0.1", port: 0})
        t.after(() => wss.close())
        await once(wss, "listening")
        const {port} = wss.address() as net.AddressInfo
        await mkdir(join(config, "wayuse"))
        await writeFile(join(config, "wayuse", "dev.env"), `WAYUSE_URL=http://127.0.0.1:${port}/base/\nWAYUSE_JWT=unused\n`)

        const io = pipes()
        const connected = once(wss, "connection")
        const result = runCLI(["--profile", "dev", "ssh-proxy"], {...io, env: {XDG_CONFIG_HOME: config}, fetch: () => assert.fail("unexpected HTTP request")})
        const [ws, req] = await connected
        assert.equal(req.url, "/base/ssh")
        assert.equal(req.headers.authorization, undefined)
        assert.equal(req.headers["sec-websocket-protocol"], undefined)
        const out = Buffer.from([0, 255, 128, 13, 10])
        const message = once(ws, "message")
        io.stdin.write(out)
        assert.deepEqual(await message, [out, true])
        ws.send(out)
        ws.close(1000)
        assert.equal(await result, 0)
        assert.deepEqual(io.stdout.read(), out)
        assert.equal(io.stderr.read(), null)
        assert.equal(io.stdin.listenerCount("data"), 0)
    })

    it("waits for the last output write and reports a late failure", async t => {
        const wss = new WebSocketServer({host: "127.0.0.1", port: 0})
        t.after(() => wss.close())
        await once(wss, "listening")
        const {port} = wss.address() as net.AddressInfo
        wss.on("connection", ws => {
            ws.send(Buffer.from("last"))
            ws.close(1000)
        })
        const io = pipes()
        const stdout = new Writable({
            write: (_chunk, _encoding, callback) => {
                // pipeInput removes its listeners when the WebSocket closes.
                io.stdin.once("pause", () => setImmediate(() => callback(new Error("output failed"))))
            },
        })
        const code = await runCLI(["ssh-proxy"], {...io, stdout, env: {WAYUSE_URL: `http://127.0.0.1:${port}/`}})
        assert.equal(code, 95)
        assert.match(String(io.stderr.read()), /output failed/)
    })

    it("closes the WebSocket on EOF without sending a terminal control message", async t => {
        const wss = new WebSocketServer({host: "127.0.0.1", port: 0})
        t.after(() => wss.close())
        await once(wss, "listening")
        const {port} = wss.address() as net.AddressInfo
        const io = pipes()
        wss.on("connection", ws => ws.on("message", () => assert.fail("unexpected message")))
        io.stdin.end()
        const code = await runCLI(["ssh-proxy"], {...io, env: {WAYUSE_URL: `http://127.0.0.1:${port}/`}})
        assert.equal(code, 0)
        assert.equal(io.stdout.read(), null)
    })

    it("tells a connection cut on the way from one refused", async t => {
        const wss = new WebSocketServer({host: "127.0.0.1", port: 0})
        t.after(() => wss.close())
        await once(wss, "listening")
        const {port} = wss.address() as net.AddressInfo
        const io = pipes()
        wss.on("connection", ws => {
            io.stdout.once("data", () => ws.terminate())
            ws.send(Buffer.from("SSH-2.0-test\r\n"))
        })
        const code = await runCLI(["ssh-proxy"], {...io, env: {WAYUSE_URL: `http://127.0.0.1:${port}/`}})
        assert.equal(code, 95)
        assert.equal(String(io.stderr.read()), `ssh-proxy: ws://127.0.0.1:${port}/ssh closed (1006)\n`)
    })

    it("reports refused upgrades only on STDERR, without a config lookup", async t => {
        const server = http.createServer((_req, res) => res.writeHead(404).end())
        t.after(() => server.close())
        await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
        const {port} = server.address() as net.AddressInfo
        const io = pipes()
        const code = await runCLI(["ssh-proxy"], {...io, env: {WAYUSE_URL: `http://127.0.0.1:${port}/`}, fetch: () => assert.fail("unexpected HTTP request")})
        assert.equal(code, 95)
        assert.equal(io.stdout.read(), null)
        assert.match(String(io.stderr.read()), /ssh-proxy: could not connect to .*\/ssh\n/)
    })
})
