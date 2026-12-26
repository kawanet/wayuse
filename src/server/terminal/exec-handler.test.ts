import assert from "node:assert/strict"
import http from "node:http"
import type net from "node:net"
import {after, before, describe, it} from "node:test"
import type {WayuseClient} from "wayuse"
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
