import assert from "node:assert/strict"
import {EventEmitter} from "node:events"
import http from "node:http"
import type net from "node:net"
import {PassThrough, Readable} from "node:stream"
import {after, before, describe, it} from "node:test"
import {resolveConfig} from "../../build/config.ts"
import {createAuthTickets} from "../../server/auth/auth-ticket.ts"
import {createUpgradeHandler} from "../../server/upgrade.ts"
import {createFakeServer} from "../../test-utils/fake-server.ts"
import type {CLIIO} from "../cli-io.ts"
import {runCLI} from "../cli.ts"

const TITLE = "client/exec/cli-exec-tty.test.ts"

// A command every host of the tests has: the Node.js that runs them.
const node = (script: string): string[] => [process.execPath, "-e", script]

// The terminal of wayuse. The test types on it, resizes it, and reads what it shows. The modes and the errors are kept in the order they come.
// Without a size, its output is not a terminal, as a file is not.
const terminalOf = (size?: {columns: number, rows: number}) => {
    const steps: string[] = []
    const decoder = new TextDecoder()
    let shown = ""
    const stdin = Object.assign(new PassThrough(), {isTTY: true, setRawMode: (mode: boolean) => void steps.push(`raw ${mode}`)})
    const stdout = Object.assign(new EventEmitter(), {
        ...size,
        write: (data: string | Uint8Array, callback?: () => void) => {
            shown += typeof data === "string" ? data : decoder.decode(data)
            callback?.()
        },
    })
    const stderr = {write: (data: string | Uint8Array) => void steps.push(`stderr ${data}`)}
    return {stdin, stdout, stderr, steps, shown: () => shown}
}

const listen = async () => {
    const config = resolveConfig({terminal: {exec: {}, run: {check: {command: "test -t 0 && echo ready", description: "Check the TTY"}, other: {command: "true"}}}}, "wayuse.config.ts")
    const tickets = createAuthTickets()
    const fake = createFakeServer({config})
    const server = http.createServer().on("upgrade", await createUpgradeHandler({config, auth: fake.auth, tickets, vncPort: () => 9, log: () => 0}))
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
    const {port} = server.address() as net.AddressInfo

    const run = (args: string[], terminal: ReturnType<typeof terminalOf>, io?: Partial<CLIIO>) => {
        const {stdin, stdout, stderr} = terminal
        return runCLI(args, {env: {WAYUSE_URL: `http://127.0.0.1:${port}/`, WAYUSE_JWT: fake.jwt}, stdin, stdout, stderr, fetch: fake.fetch, ...io})
    }

    const close = () => new Promise(resolve => server.close(resolve))
    return {run, close}
}

describe(TITLE, () => {
    let server: Awaited<ReturnType<typeof listen>>

    before(async () => {
        server = await listen()
    })

    after(() => server.close())

    it("lists only names and descriptions, and runs a name with a TTY", async () => {
        const list = terminalOf()
        assert.equal(await server.run(["run"], list), 0)
        assert.equal(list.shown(), "check  Check the TTY\nother\n")
        assert.deepEqual(list.steps, [])
        const terminal = terminalOf()
        assert.equal(await server.run(["run", "check"], terminal), 0)
        assert.equal(terminal.shown(), "ready\r\n")
        assert.deepEqual(terminal.steps, ["raw true", "raw false"])
    })

    it("runs the command in a terminal of the size of this one", async () => {
        const terminal = terminalOf({columns: 100, rows: 30})
        const code = await server.run(["exec", "-t", ...node(`console.log([process.stdout.isTTY, process.stdout.columns, process.stdout.rows].join(" "))`)], terminal)
        assert.equal(code, 0)
        assert.equal(terminal.shown(), "true 100 30\r\n")
    })

    it("tells the command each new size of this one", async () => {
        const terminal = terminalOf({columns: 100, rows: 30})
        // The timer keeps the command for the resize, and ends it should none come.
        const done = server.run(["exec", "--tty", ...node(`process.stdout.on("resize", () => { console.log([process.stdout.columns, process.stdout.rows].join(" ")); process.exit(0) }); console.log("ready"); setTimeout(() => process.exit(9), 10000)`)], terminal)

        const until = Date.now() + 5000
        while (!terminal.shown().includes("ready") && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 12))
        terminal.stdout.columns = 120
        terminal.stdout.rows = 40
        terminal.stdout.emit("resize")

        assert.equal(await done, 0)
        assert.equal(terminal.shown(), "ready\r\n120 40\r\n")
    })

    it("passes the keys, and Ctrl-C ends the command there, not wayuse here", async () => {
        const terminal = terminalOf({columns: 100, rows: 30})
        const done = server.run(["exec", "-t", ...node(`console.log("ready"); setTimeout(() => process.exit(9), 10000)`)], terminal)

        const until = Date.now() + 5000
        while (!terminal.shown().includes("ready") && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 12))
        terminal.stdin.write("typed")
        // The terminal there echoes the keys.
        while (!terminal.shown().includes("typed") && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 12))
        terminal.stdin.write("\x03")

        assert.equal(await done, 130)
        assert.deepEqual(terminal.steps, ["raw true", "raw false"])
    })

    it("gives this terminal back as it was, before it says why the command failed", async () => {
        const terminal = terminalOf({columns: 100, rows: 30})
        const code = await server.run(["exec", "-t", "wayuse-no-such-command"], terminal)
        assert.equal(code, 127)
        assert.deepEqual(terminal.steps, ["raw true", "raw false", "stderr wayuse-no-such-command: command not found\n"])
        assert.equal(terminal.stdin.listenerCount("data"), 0)
        assert.equal(terminal.stdout.listenerCount("resize"), 0)
    })

    it("gives this terminal back as well when its output fails", async () => {
        const terminal = terminalOf({columns: 100, rows: 30})
        const stdout = {columns: 100, rows: 30, write: (_data: string | Uint8Array, callback?: (error?: Error) => void) => callback?.(new Error("write ENOSPC"))}
        const code = await server.run(["exec", "-t", ...node(`process.stdout.write("x")`)], terminal, {stdout})
        assert.equal(code, 95)
        assert.deepEqual(terminal.steps, ["raw true", "raw false", "stderr write ENOSPC\n"])
    })

    it("starts at 80x24 when this one tells no size", async () => {
        const script = `console.log([process.stdout.columns, process.stdout.rows].join(" "))`

        const file = terminalOf()
        assert.equal(await server.run(["exec", "-t", ...node(script)], file), 0)
        assert.equal(file.shown(), "80 24\r\n")

        const unknown = terminalOf({columns: 0, rows: 0})
        assert.equal(await server.run(["exec", "-t", ...node(script)], unknown), 0)
        assert.equal(unknown.shown(), "80 24\r\n")
    })

    it("needs a terminal as its STDIN, as docker exec -it does", async () => {
        const piped = terminalOf({columns: 100, rows: 30})
        assert.equal(await server.run(["exec", "-t", "true"], piped, {stdin: Readable.from([])}), 95)
        assert.deepEqual(piped.steps, ["stderr the input device is not a TTY\n"])

        const none = terminalOf({columns: 100, rows: 30})
        assert.equal(await server.run(["exec", "-t", "true"], none, {stdin: undefined}), 95)
        assert.deepEqual(none.steps, ["stderr the input device is not a TTY\n"])
    })
})
