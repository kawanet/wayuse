import assert from "node:assert/strict"
import {realpathSync} from "node:fs"
import http from "node:http"
import type net from "node:net"
import {basename, dirname} from "node:path"
import {after, before, describe, it} from "node:test"
import type {WayuseClient} from "wayuse"
import {STDIN, frameOf} from "../../api/exec-protocol.ts"
import {resolveConfig} from "../../build/config.ts"
import {listen} from "../../test-utils/exec-server.ts"
import {connect} from "../../test-utils/ws-client.ts"
import {createAuthTickets} from "../auth/auth-ticket.ts"
import {createUpgradeHandler} from "../upgrade.ts"

const TITLE = "server/terminal/exec-pty.test.ts"

// A command every host of the tests has: the Node.js that runs them.
const node = (script: string): string[] => [process.execPath, "-e", script]

const TTY = {cols: 80, rows: 24}

interface Received {
    /** The bytes of the terminal, joined. */
    output: string
    /** The channel of each binary message. */
    channels: Set<number>
    exit?: WayuseClient.ExecExit
    close: {code: number, reason: string}
}

// Everything the server sends until it closes.
const receive = (ws: WebSocket) => new Promise<Received>(resolve => {
    let output = ""
    const channels = new Set<number>()
    let exit: WayuseClient.ExecExit | undefined
    ws.addEventListener("message", ({data}) => {
        if (typeof data === "string") return void (exit = JSON.parse(data))
        const bytes = new Uint8Array(data as ArrayBuffer)
        channels.add(bytes[0]!)
        output += Buffer.from(bytes.subarray(1)).toString()
    })
    ws.addEventListener("close", ({code, reason}) => resolve({output, channels, exit, close: {code, reason}}))
})

// The first output of the command, once it is ready for what the test sends.
const ready = (ws: WebSocket) => new Promise<string>(resolve => ws.addEventListener("message", ({data}) => resolve(Buffer.from(data as ArrayBuffer).subarray(1).toString()), {once: true}))

describe(TITLE, () => {
    const tickets = createAuthTickets()
    const lines: string[] = []
    let server: http.Server
    let origin: string

    const open = (path = "exec") => connect(`ws://${origin}/${path}`, ["v1.wayuse", `ticket.${tickets.issue()}`])

    const exec = async (request: unknown, path = "exec"): Promise<Received> => {
        const ws = await open(path)
        const received = receive(ws)
        ws.send(JSON.stringify(request))
        return received
    }

    // A server of its own, for a command that is given an environment.
    const execWith = async (env: NodeJS.ProcessEnv, request: unknown): Promise<Received> => {
        const config = resolveConfig({terminal: {exec: {}}}, "wayuse.config.ts")
        const other = await listen(await createUpgradeHandler({auth: {audience: "wayuse"}, config, tickets, vncPort: () => 9, log: () => 0, env}))
        try {
            const ws = await connect(`ws://${other.origin}/exec`, ["v1.wayuse", `ticket.${tickets.issue()}`])
            const received = receive(ws)
            ws.send(JSON.stringify(request))
            return await received
        } finally {
            other.server.closeAllConnections()
            await new Promise(resolve => other.server.close(resolve))
        }
    }

    before(async () => {
        const config = resolveConfig({terminal: {exec: {}, run: {ok: {command: "/bin/true"}, test: {command: "false || printf hello | tr a-z A-Z"}, missing: {command: "/wayuse/no-such-file"}}}}, "wayuse.config.ts")
        server = http.createServer().on("upgrade", await createUpgradeHandler({auth: {audience: "wayuse"}, config, tickets, vncPort: () => 9, log: line => lines.push(line)}))
        await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
        origin = `127.0.0.1:${(server.address() as net.AddressInfo).port}`
    })

    after(async () => {
        server.closeAllConnections()
        await new Promise(resolve => server.close(resolve))
    })

    it("runs the command in a terminal of the size asked, with its STDERR on the channel of STDOUT", async () => {
        const {output, channels, exit} = await exec({command: node(`process.stdout.write(\`\${process.stdout.isTTY} \${process.stdout.columns}x\${process.stdout.rows}\`); process.stderr.write(" err")`), tty: {cols: 100, rows: 30}})
        assert.equal(output, "true 100x30 err")
        assert.deepEqual([...channels], [1])
        assert.deepEqual(exit, {code: 0})
    })

    it("gives the command its TERM, and inherits SHELL", async () => {
        const {output} = await exec({command: node(`process.stdout.write(\`\${process.env.TERM} \${process.env.SHELL}\`)`), tty: TTY})
        assert.equal(output, `xterm-256color ${process.env.SHELL}`)
    })

    it("rejects requests sent to the other endpoint", async () => {
        const unknown = (name: string) => ({code: 1008, reason: `Unknown parameter: ${name}`})
        assert.deepEqual((await exec({run: "ok", tty: TTY})).close, unknown("run"))
        assert.deepEqual((await exec({command: ["true"], tty: TTY}, "run")).close, unknown("command"))
        assert.deepEqual((await exec({run: "ok", command: ["true"], tty: TTY})).close, unknown("run"))
    })

    it("resolves names to executable paths or shell lines on the server", async () => {
        assert.deepEqual((await exec({run: "ok", tty: TTY}, "run")).exit, {code: 0})
        assert.equal((await exec({run: "test", tty: TTY}, "run")).output, "HELLO")
        assert.equal((await exec({run: "missing", tty: TTY}, "run")).exit?.code, 127)
    })

    it("distinguishes unknown names from malformed requests after authentication", async () => {
        for (const run of ["unknown", "constructor", "__proto__"]) {
            assert.deepEqual((await exec({run, tty: TTY}, "run")).close, {code: 1008, reason: "Unknown command name"})
        }
        const refusals: [unknown, string][] = [
            [{run: "ok"}, "Missing parameter: tty"],
            [{run: "unknown", tty: {}}, "Invalid request"],
            [{run: 1, tty: TTY}, "Invalid request"],
            [{run: "ok", tty: TTY, command: ["true"]}, "Unknown parameter: command"],
            [{run: "ok", tty: TTY, cwd: "/"}, "Unknown parameter: cwd"],
        ]
        for (const [request, reason] of refusals) {
            assert.deepEqual((await exec(request, "run")).close, {code: 1008, reason})
        }
    })

    it("resizes the terminal as the client asks, and ignores a size it cannot have", async () => {
        const ws = await open()
        const received = receive(ws)
        const first = ready(ws)
        // It gives up after a while, so a broken test leaves no process behind.
        ws.send(JSON.stringify({command: node(`process.stdout.on("resize", () => { process.stdout.write(\` \${process.stdout.columns}x\${process.stdout.rows}\`); process.exit() }); process.stdout.write("ready"); setTimeout(() => process.exit(9), 10000)`), tty: TTY}))
        await first
        for (const tty of [{cols: 0, rows: 30}, {cols: 65536, rows: 30}, {cols: 100.5, rows: 30}, {cols: 100}, "100x30", null]) ws.send(JSON.stringify({tty}))
        ws.send(JSON.stringify({tty: {cols: 120, rows: 40}}))

        const {output, exit} = await received
        assert.equal(output, "ready 120x40")
        assert.deepEqual(exit, {code: 0})
    })

    it("passes the keys to the terminal, which echoes them, and ignores the end of the STDIN", async () => {
        const ws = await open()
        const received = receive(ws)
        ws.send(JSON.stringify({command: node(`process.stdin.on("data", data => { process.stdout.write(\`got \${JSON.stringify(String(data))}\`); process.exit() }).on("end", () => { process.stdout.write("end"); process.exit() })`), tty: TTY}))
        ws.send(JSON.stringify({eof: true}))
        ws.send(frameOf(STDIN, new TextEncoder().encode("hi\r")))

        const {output, exit} = await received
        assert.equal(output, `hi\r\ngot "hi\\n"`)
        assert.deepEqual(exit, {code: 0})
    })

    it("says a command it cannot find or cannot run as it does with pipes", async () => {
        const file = import.meta.filename
        for (const [command, code] of [[["wayuse-no-such-command"], 127], [[file], 126], [["/"], 126]] as const) {
            const {exit} = await exec({command, tty: TTY})
            assert.equal(exit?.code, code, command[0])
            assert.deepEqual(exit, (await exec({command})).exit)
        }
    })

    it("runs the command in the directory asked, and finds a command there by its path", async () => {
        const file = realpathSync(process.execPath)
        const {output, exit} = await exec({command: [`./${basename(file)}`, "-e", "process.stdout.write(process.cwd())"], cwd: dirname(file), tty: TTY})
        assert.equal(output, dirname(file))
        assert.deepEqual(exit, {code: 0})
    })

    it("finds a command by a relative PATH from the directory asked", async () => {
        const file = realpathSync(process.execPath)
        const {output, exit} = await execWith({PATH: "."}, {command: [basename(file), "-e", "process.stdout.write(process.cwd())"], cwd: dirname(file), tty: TTY})
        assert.equal(output, dirname(file))
        assert.deepEqual(exit, {code: 0})
    })

    it("runs the command with the environment given to the server, and leaves a variable that is undefined unset", async () => {
        const {output, exit} = await execWith({GREETING: "hello", CLEARED: undefined}, {command: node(`process.stdout.write(JSON.stringify([process.env.GREETING, process.env.CLEARED ?? null, process.env.SHELL ?? null]))`), tty: TTY})
        assert.deepEqual(JSON.parse(output), ["hello", null, null])
        assert.deepEqual(exit, {code: 0})
    })

    it("says the signal that ended the command", async () => {
        const {exit} = await exec({command: node(`process.kill(process.pid, "SIGTERM")`), tty: TTY})
        assert.deepEqual(exit, {code: 143, signal: "SIGTERM"})
    })

    it("holds the output back while the client asks for a pause", async () => {
        const size = 4 * 1024 * 1024
        const ws = await open()
        let bytes = 0
        let exited = false
        ws.addEventListener("message", ({data}) => {
            if (typeof data === "string") exited = true
            else bytes += (data as ArrayBuffer).byteLength - 1
        })
        const received = receive(ws)
        ws.send(JSON.stringify({command: node(`process.stdout.write("x".repeat(${size}))`), tty: TTY}))
        ws.send(JSON.stringify({pause: true}))

        const until = Date.now() + 5000
        while (!bytes && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 12))
        // A command left free writes it all and exits well within this.
        await new Promise(resolve => setTimeout(resolve, 300))
        assert.ok(bytes && bytes < size, `${bytes} bytes`)
        assert.equal(exited, false)

        ws.send(JSON.stringify({pause: false}))
        const {output, exit} = await received
        assert.equal(output.length, size)
        assert.deepEqual(exit, {code: 0})
    })

    it("sends the last output of a command that ends while the client asks for a pause", async () => {
        const ws = await open()
        const received = receive(ws)
        ws.send(JSON.stringify({command: node(`process.stdout.write("start"); setTimeout(() => process.stdout.write("end"), 100)`), tty: TTY}))
        ws.send(JSON.stringify({pause: true}))

        const {output, exit} = await received
        assert.equal(output, "startend")
        assert.deepEqual(exit, {code: 0})
    })

    it("hangs up on the command when the client leaves", async () => {
        const from = lines.length
        const ws = await open()
        const first = ready(ws)
        ws.send(JSON.stringify({command: node(`process.stdout.write("ready"); setInterval(() => {}, 1000)`), tty: TTY}))
        await first
        ws.close()

        const until = Date.now() + 5000
        while (!lines.slice(from).some(line => / exited /.test(line)) && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 12))
        assert.match(lines.slice(from).join("\n"), /^exec .+ exited SIGHUP \d+ ms$/m)
    })

    it("hangs up on what the command has started too, when the client leaves", async () => {
        const ws = await open()
        const first = ready(ws)
        ws.send(JSON.stringify({command: ["/bin/sh", "-c", "sleep 77 & echo $!; wait"], tty: TTY}))
        const pid = Number(await first)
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

    it("closes with 1008 a first message with a size no terminal can have", async () => {
        for (const tty of [{cols: 0, rows: 24}, {cols: 80, rows: 65536}, {cols: 80.5, rows: 24}, {cols: 80}, "80x24", [80, 24]]) {
            const {exit, close} = await exec({command: node(""), tty})
            assert.equal(exit, undefined)
            assert.equal(close.code, 1008, JSON.stringify(tty))
        }
    })

    it("runs with pipes for a tty of null", async () => {
        const {channels, exit} = await exec({command: node(`process.stderr.write("err")`), tty: null})
        assert.deepEqual([...channels], [2])
        assert.deepEqual(exit, {code: 0})
    })
})
