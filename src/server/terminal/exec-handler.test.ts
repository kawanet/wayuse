import assert from "node:assert/strict"
import http from "node:http"
import type net from "node:net"
import {after, before, describe, it} from "node:test"
import type {WayuseClient} from "wayuse"
import {STDIN, frameOf} from "../../api/exec-protocol.ts"
import {resolveConfig} from "../../build/config.ts"
import {connect, socketOf, statusOf} from "../../test-utils/ws-client.ts"
import {createAuthTickets} from "../auth/auth-ticket.ts"
import {createUpgradeHandler} from "../upgrade.ts"

const TITLE = "server/terminal/exec-handler.test.ts"

// A command every host of the tests has: the Node.js that runs them.
const node = (script: string): string[] => [process.execPath, "-e", script]

interface Received {
    /** The bytes of each channel, joined. STDOUT and STDERR are two pipes, so their order is not kept. */
    channels: Record<number, string>
    exit?: WayuseClient.ExecExit
    close: {code: number, reason: string}
}

// Everything the server sends until it closes.
const receive = (ws: WebSocket) => new Promise<Received>(resolve => {
    const channels: Record<number, string> = {}
    let exit: WayuseClient.ExecExit | undefined
    ws.addEventListener("message", ({data}) => {
        if (typeof data === "string") return void (exit = JSON.parse(data))
        const bytes = new Uint8Array(data as ArrayBuffer)
        channels[bytes[0]!] = (channels[bytes[0]!] ?? "") + Buffer.from(bytes.subarray(1)).toString()
    })
    ws.addEventListener("close", ({code, reason}) => resolve({channels, exit, close: {code, reason}}))
})

const listen = async (handler: Awaited<ReturnType<typeof createUpgradeHandler>>) => {
    const server = http.createServer().on("upgrade", handler)
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
    const {port} = server.address() as net.AddressInfo
    return {server, origin: `127.0.0.1:${port}`}
}

describe(TITLE, () => {
    const tickets = createAuthTickets()
    const lines: string[] = []
    const config = resolveConfig({terminal: {exec: {}}}, "wayuse.config.ts")
    let server: http.Server
    let origin: string

    const exec = async (command: unknown): Promise<Received> => {
        const ws = await connect(`ws://${origin}/exec`, ["v1.wayuse", `ticket.${tickets.issue()}`])
        const received = receive(ws)
        ws.send(JSON.stringify({command}))
        return received
    }

    before(async () => {
        ({server, origin} = await listen(await createUpgradeHandler({auth: {audience: "wayuse"}, config, tickets, vncPort: () => 9, log: line => lines.push(line)})))
    })

    after(async () => {
        server.closeAllConnections()
        await new Promise(resolve => server.close(resolve))
    })

    it("sends the output of the command on the channels of STDOUT and STDERR, and then its exit code", async () => {
        const {channels, exit, close} = await exec(node(`process.stdout.write("out"); process.stderr.write("err"); process.exitCode = 3`))
        assert.deepEqual(channels, {1: "out", 2: "err"})
        assert.deepEqual(exit, {code: 3})
        assert.equal(close.code, 1000)
    })

    it("runs the arguments as they are, without a shell", async () => {
        const {channels, exit} = await exec(node(`process.stdout.write(JSON.stringify(process.argv.slice(1)))`).concat(["a b", "$HOME", "*"]))
        assert.deepEqual(JSON.parse(channels[1]!), ["a b", "$HOME", "*"])
        assert.deepEqual(exit, {code: 0})
    })

    it("inherits SHELL from the server", async () => {
        const {channels} = await exec(node("console.log(JSON.stringify([process.env.SHELL]))"))
        assert.deepEqual(JSON.parse(channels[1]!), [process.env.SHELL ?? null])
    })

    it("says a command it cannot find as a shell does", async () => {
        const {channels, exit} = await exec(["wayuse-no-such-command"])
        assert.deepEqual(channels, {})
        assert.deepEqual(exit, {code: 127, message: "wayuse-no-such-command: command not found"})
    })

    it("runs the command in the directory asked, with PWD telling it", async () => {
        const ws = await connect(`ws://${origin}/exec`, ["v1.wayuse", `ticket.${tickets.issue()}`])
        const received = receive(ws)
        ws.send(JSON.stringify({command: node(`process.stdout.write(\`\${process.cwd()} \${process.env.PWD}\`)`), cwd: "/"}))
        assert.deepEqual((await received).channels, {1: "/ /"})
    })

    it("says a directory it cannot enter, and a command it cannot find in one it can", async () => {
        const missing = await connect(`ws://${origin}/exec`, ["v1.wayuse", `ticket.${tickets.issue()}`])
        const fromMissing = receive(missing)
        missing.send(JSON.stringify({command: node(""), cwd: "/wayuse-no-such-directory"}))
        assert.deepEqual((await fromMissing).exit, {code: 126, message: "/wayuse-no-such-directory: no such directory"})

        const file = await connect(`ws://${origin}/exec`, ["v1.wayuse", `ticket.${tickets.issue()}`])
        const fromFile = receive(file)
        file.send(JSON.stringify({command: node(""), cwd: import.meta.filename}))
        assert.deepEqual((await fromFile).exit, {code: 126, message: `${import.meta.filename}: no such directory`})

        const root = await connect(`ws://${origin}/exec`, ["v1.wayuse", `ticket.${tickets.issue()}`])
        const fromRoot = receive(root)
        root.send(JSON.stringify({command: ["wayuse-no-such-command"], cwd: "/"}))
        assert.deepEqual((await fromRoot).exit, {code: 127, message: "wayuse-no-such-command: command not found"})
    })

    it("says a command it cannot start, and stays up", async () => {
        const {exit} = await exec(["/bin/echo", "x".repeat(4 * 1024 * 1024)])
        assert.deepEqual(exit, {code: 126, message: "/bin/echo: spawn E2BIG"})
    })

    it("says the signal that ended the command", async () => {
        const {exit} = await exec(node(`process.kill(process.pid, "SIGTERM")`))
        assert.deepEqual(exit, {code: 143, signal: "SIGTERM"})
    })

    it("hangs up on the command when the client leaves", async () => {
        const ws = await connect(`ws://${origin}/exec`, ["v1.wayuse", `ticket.${tickets.issue()}`])
        const ready = new Promise(resolve => ws.addEventListener("message", resolve, {once: true}))
        ws.send(JSON.stringify({command: node(`process.stdout.write("ready"); setInterval(() => {}, 1000)`)}))
        await ready
        ws.close()

        const until = Date.now() + 5000
        while (!lines.some(line => / exited SIGHUP /.test(line)) && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 12))
        assert.match(lines.join("\n"), /^exec .+ exited SIGHUP \d+ ms$/m)
    })

    it("hangs up on what the command has started too, when the client leaves", async () => {
        const ws = await connect(`ws://${origin}/exec`, ["v1.wayuse", `ticket.${tickets.issue()}`])
        const started = new Promise<number>(resolve => ws.addEventListener("message", ({data}) => resolve(Number(Buffer.from(data as ArrayBuffer).subarray(1).toString())), {once: true}))
        ws.send(JSON.stringify({command: ["/bin/sh", "-c", "sleep 77 & echo $!; wait"]}))
        const pid = await started
        ws.close()

        const alive = () => {
            try {
                return process.kill(pid, 0)
            } catch {
                return false
            }
        }
        const until = Date.now() + 5000
        while (alive() && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 12))
        const left = alive()
        if (left) process.kill(pid)
        assert.equal(left, false)
    })

    it("closes the output of a command that ignores the hangup, which then fails to write", async () => {
        const from = lines.length
        const ws = await connect(`ws://${origin}/exec`, ["v1.wayuse", `ticket.${tickets.issue()}`])
        const ready = new Promise(resolve => ws.addEventListener("message", resolve, {once: true}))
        ws.send(JSON.stringify({command: node(`process.on("SIGHUP", () => {}); setInterval(() => process.stdout.write("x"), 1)`)}))
        await ready
        ws.close()

        // Node.js ignores SIGPIPE, and ends with 1 at a write to a closed pipe.
        const until = Date.now() + 5000
        while (!lines.slice(from).some(line => / exited /.test(line)) && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 12))
        assert.match(lines.slice(from).join("\n"), /^exec .+ exited 1 \d+ ms$/m)
    })

    it("holds the output back while the client asks for a pause", async () => {
        const size = 4 * 1024 * 1024
        const ws = await connect(`ws://${origin}/exec`, ["v1.wayuse", `ticket.${tickets.issue()}`])
        let bytes = 0
        let exited = false
        ws.addEventListener("message", ({data}) => {
            if (typeof data === "string") exited = true
            else bytes += (data as ArrayBuffer).byteLength - 1
        })
        const received = receive(ws)
        ws.send(JSON.stringify({command: node(`process.stdout.write("x".repeat(${size}))`)}))
        ws.send(JSON.stringify({pause: true}))
        // Only text with a boolean ends a pause.
        for (const message of [JSON.stringify({pause: "false"}), JSON.stringify({pause: 0}), "{}", "null", "hi", new TextEncoder().encode(JSON.stringify({pause: false}))]) ws.send(message)

        const until = Date.now() + 5000
        while (!bytes && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 12))
        // A command left free writes it all and exits well within this.
        await new Promise(resolve => setTimeout(resolve, 300))
        assert.ok(bytes && bytes < size, `${bytes} bytes`)
        assert.equal(exited, false)

        ws.send(JSON.stringify({pause: false}))
        const {channels, exit} = await received
        assert.equal(channels[1]?.length, size)
        assert.deepEqual(exit, {code: 0})
    })

    it("passes the STDIN to the command until its end, and drops the rest", async () => {
        const ws = await connect(`ws://${origin}/exec`, ["v1.wayuse", `ticket.${tickets.issue()}`])
        const received = receive(ws)
        const encoder = new TextEncoder()
        ws.send(JSON.stringify({command: node(`process.stdin.pipe(process.stdout)`)}))
        ws.send(frameOf(STDIN, encoder.encode("std")))
        ws.send(frameOf(1, encoder.encode("not stdin")))
        ws.send(frameOf(STDIN, encoder.encode("in")))
        ws.send(JSON.stringify({eof: true}))
        ws.send(frameOf(STDIN, encoder.encode("late")))

        const {channels, exit} = await received
        assert.deepEqual(channels, {1: "stdin"})
        assert.deepEqual(exit, {code: 0})
    })

    it("asks the client for a pause while the command is slow to read its STDIN", async () => {
        const size = 4 * 1024 * 1024
        const ws = await connect(`ws://${origin}/exec`, ["v1.wayuse", `ticket.${tickets.issue()}`])
        const texts: unknown[] = []
        ws.addEventListener("message", ({data}) => {
            if (typeof data === "string") texts.push(JSON.parse(data))
        })
        const received = receive(ws)
        ws.send(JSON.stringify({command: node(`setTimeout(() => { let n = 0; process.stdin.on("data", chunk => n += chunk.length).on("end", () => console.log(String(n))) }, 500)`)}))
        const chunk = new Uint8Array(64 * 1024)
        for (let sent = 0; sent < size; sent += chunk.length) ws.send(frameOf(STDIN, chunk))
        ws.send(JSON.stringify({eof: true}))
        ws.send(frameOf(STDIN, chunk))

        const {channels, exit} = await received
        assert.equal(channels[1], `${size}\n`)
        assert.deepEqual(exit, {code: 0})
        assert.deepEqual(texts[0], {pause: true})
        assert.deepEqual(texts.slice(-2), [{pause: false}, {code: 0}])
    })

    it("drops the STDIN of a command that has ended without reading it, and stays up", async () => {
        const ws = await connect(`ws://${origin}/exec`, ["v1.wayuse", `ticket.${tickets.issue()}`])
        const received = receive(ws)
        ws.send(JSON.stringify({command: node(`process.exitCode = 4`)}))
        const chunk = new Uint8Array(64 * 1024)
        for (let i = 0; i < 16; i++) ws.send(frameOf(STDIN, chunk))

        assert.deepEqual((await received).exit, {code: 4})
        assert.deepEqual((await exec(node(`process.exitCode = 5`))).exit, {code: 5})
    })

    it("closes the STDIN of a command that ignores the hangup, which then reads its end", async () => {
        const from = lines.length
        const ws = await connect(`ws://${origin}/exec`, ["v1.wayuse", `ticket.${tickets.issue()}`])
        const ready = new Promise(resolve => ws.addEventListener("message", resolve, {once: true}))
        // It gives up after a while, so a broken test leaves no process behind.
        ws.send(JSON.stringify({command: node(`process.on("SIGHUP", () => {}); process.stdin.on("end", () => process.exit(7)).resume(); process.stdout.write("ready"); setTimeout(() => process.exit(9), 10000)`)}))
        await ready
        ws.close()

        const until = Date.now() + 5000
        while (!lines.slice(from).some(line => / exited /.test(line)) && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 12))
        assert.match(lines.slice(from).join("\n"), /^exec .+ exited 7 \d+ ms$/m)
    })

    it("closes with 1008 a first message it cannot read", async () => {
        for (const command of [undefined, [], "hostname", [""], [1], ["host\0name"]]) {
            const {exit, close} = await exec(command)
            assert.equal(exit, undefined)
            assert.equal(close.code, 1008, JSON.stringify(command))
        }
    })

    it("closes with 1008 a directory that is not an absolute path", async () => {
        for (const cwd of ["tmp", "", 1, ["/"], "/t\0mp"]) {
            const ws = await connect(`ws://${origin}/exec`, ["v1.wayuse", `ticket.${tickets.issue()}`])
            const received = receive(ws)
            ws.send(JSON.stringify({command: node(""), cwd}))
            const {exit, close} = await received
            assert.equal(exit, undefined)
            assert.equal(close.code, 1008, JSON.stringify(cwd))
        }
    })

    it("logs a frame that breaks the protocol, and stays up", async () => {
        const socket = await socketOf(`http://${origin}/exec`, `v1.wayuse, ticket.${tickets.issue()}`)
        // A client must mask what it sends. This text frame of "hi" is not masked.
        socket.write(Buffer.from([0x81, 0x02, 0x68, 0x69]))

        const until = Date.now() + 5000
        while (!lines.some(line => line.startsWith("exec RangeError")) && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 12))
        socket.destroy()
        assert.match(lines.join("\n"), /^exec RangeError: Invalid WebSocket frame: MASK must be set$/m)
        assert.deepEqual((await exec(node(`process.exitCode = 5`))).exit, {code: 5})
    })

    it("takes a ticket only once, as the relay of wayvnc does", async () => {
        const ticket = tickets.issue()
        const ws = await connect(`ws://${origin}/exec`, ["v1.wayuse", `ticket.${ticket}`])
        ws.close()
        assert.equal(await statusOf(`http://${origin}/exec`, `v1.wayuse, ticket.${ticket}`), 403)
        assert.equal(await statusOf(`http://${origin}/exec`), 401)
    })

    it("has no /exec in an image that has no terminal", async () => {
        const other = await listen(await createUpgradeHandler({auth: {audience: "wayuse"}, config: resolveConfig({}, "wayuse.config.ts"), tickets, vncPort: () => 9, log: () => 0}))
        try {
            assert.equal(await statusOf(`http://${other.origin}/exec`, `v1.wayuse, ticket.${tickets.issue()}`), 404)
        } finally {
            await new Promise(resolve => other.server.close(resolve))
        }
    })
})
