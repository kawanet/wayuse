import assert from "node:assert/strict"
import http from "node:http"
import type net from "node:net"
import {after, before, describe, it} from "node:test"
import {resolveConfig} from "../build/config.ts"
import {createAuthTickets, ticketProtocolsOf} from "../server/auth/auth-ticket.ts"
import {createUpgradeHandler} from "../server/upgrade.ts"
import {endLineOf, runInTerminal} from "./terminal-session.ts"

const TITLE = "console/terminal-session.test.ts"

// A command every host of the tests has: the Node.js that runs them.
const node = (script: string): string[] => [process.execPath, "-e", script]

type Listener<T> = (value: T) => void

// A terminal as xterm.js has it. The test types on it, resizes it, holds what it draws, and reads what it has drawn.
const terminalOf = (cols: number, rows: number) => {
    const decoder = new TextDecoder()
    let shown = ""
    let bytes = 0
    let held: (() => void)[] | undefined
    const data: Listener<string>[] = []
    const binary: Listener<string>[] = []
    const resize: Listener<{cols: number, rows: number}>[] = []
    const on = <T>(list: Listener<T>[]) => (listener: Listener<T>) => {
        list.push(listener)
        return {dispose: () => void list.splice(list.indexOf(listener), 1)}
    }
    const term = {
        cols,
        rows,
        write: (chunk: Uint8Array, callback?: () => void) => {
            shown += decoder.decode(chunk, {stream: true})
            bytes += chunk.byteLength
            if (held) held.push(() => callback?.())
            else callback?.()
        },
        onData: on(data),
        onBinary: on(binary),
        onResize: on(resize),
    }
    return {
        term,
        type: (text: string) => data.forEach(listener => listener(text)),
        typeBinary: (text: string) => binary.forEach(listener => listener(text)),
        resize: (size: {cols: number, rows: number}) => resize.forEach(listener => listener(size)),
        hold: () => void (held = []),
        release: () => {
            const callbacks = held ?? []
            held = undefined
            for (const callback of callbacks) callback()
        },
        listening: () => data.length + binary.length + resize.length,
        shown: () => shown,
        bytes: () => bytes,
    }
}

const until = async (check: () => boolean) => {
    const end = Date.now() + 5000
    while (!check() && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 12))
}

describe(TITLE, () => {
    let server: http.Server
    let url: string
    let runUrl: string
    const tickets = createAuthTickets()
    const config = resolveConfig({terminal: {exec: {}, run: {check: {command: "printf ready"}}}}, "wayuse.config.ts")

    before(async () => {
        server = http.createServer().on("upgrade", await createUpgradeHandler({auth: {audience: "wayuse"}, config, tickets, vncPort: () => 9, log: () => 0}))
        await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
        url = `ws://127.0.0.1:${(server.address() as net.AddressInfo).port}/exec`
        runUrl = new URL("/run", url).href
    })

    after(() => new Promise(resolve => server.close(resolve)))

    const run = (command: string[], terminal: ReturnType<typeof terminalOf>, onOpen?: () => void) =>
        runInTerminal({url, protocols: ticketProtocolsOf(tickets.issue()), request: {command}, term: terminal.term, onOpen})

    it("asks the server to run a name with a one-time ticket", async () => {
        const terminal = terminalOf(80, 24)
        const exit = await runInTerminal({url: runUrl, protocols: ticketProtocolsOf(tickets.issue()), request: {run: "check"}, term: terminal.term})
        assert.deepEqual(exit, {code: 0})
        assert.equal(terminal.shown(), "ready")
    })

    it("runs the command in a terminal of the size of this one, and resolves to how it ended", async () => {
        const terminal = terminalOf(100, 30)
        let opened = false
        const exit = await run(node(`console.log([process.stdout.isTTY, process.stdout.columns, process.stdout.rows].join(" ")); process.exitCode = 3`), terminal, () => (opened = true))
        assert.deepEqual(exit, {code: 3})
        assert.equal(terminal.shown(), "true 100 30\r\n")
        assert.equal(opened, true)
    })

    it("sends what is typed as UTF-8", async () => {
        const terminal = terminalOf(100, 30)
        const done = run(node(`process.stdin.once("data", line => { console.log(JSON.stringify(String(line))); process.exit(0) }); console.log("ready"); setTimeout(() => process.exit(9), 10000)`), terminal)
        await until(() => terminal.shown().includes("ready"))
        terminal.type("日本\r")
        assert.deepEqual(await done, {code: 0})
        assert.match(terminal.shown(), /"日本\\n"\r\n$/)
    })

    it("sends the bytes of a binary report as they are", async () => {
        const terminal = terminalOf(100, 30)
        const done = run(node(`process.stdin.setRawMode(true); process.stdin.once("data", bytes => { console.log(bytes.toString("hex")); process.exit(0) }); console.log("ready"); setTimeout(() => process.exit(9), 10000)`), terminal)
        await until(() => terminal.shown().includes("ready"))
        terminal.typeBinary("\x1b[M\x80\xff")
        assert.deepEqual(await done, {code: 0})
        assert.match(terminal.shown(), /\r\n1b5b4d80ff\r\n$/)
    })

    it("tells the command each new size of this one", async () => {
        const terminal = terminalOf(100, 30)
        // The timer keeps the command for the resize, and ends it should none come.
        const done = run(node(`process.stdout.on("resize", () => { console.log([process.stdout.columns, process.stdout.rows].join(" ")); process.exit(0) }); console.log("ready"); setTimeout(() => process.exit(9), 10000)`), terminal)
        await until(() => terminal.shown().includes("ready"))
        terminal.resize({cols: 120, rows: 40})
        assert.deepEqual(await done, {code: 0})
        assert.equal(terminal.shown(), "ready\r\n120 40\r\n")
    })

    it("holds the output while xterm.js is slow to draw it, and then shows the whole of it", async () => {
        const size = 8 * 1024 * 1024
        const terminal = terminalOf(100, 30)
        terminal.hold()
        const done = run(node(`process.stdout.write("x".repeat(${size}))`), terminal)

        await until(() => terminal.bytes() >= 256 * 1024)
        // A command left free writes it all and exits well within this.
        await new Promise(resolve => setTimeout(resolve, 300))
        assert.ok(terminal.bytes() >= 256 * 1024 && terminal.bytes() < size, `${terminal.bytes()} bytes`)

        terminal.release()
        assert.deepEqual(await done, {code: 0})
        assert.equal(terminal.bytes(), size)
    })

    it("ends as the command ends by a signal, such as Ctrl-C, and leaves the terminal alone", async () => {
        const terminal = terminalOf(100, 30)
        const done = run(node(`console.log("ready"); setTimeout(() => process.exit(9), 10000)`), terminal)
        await until(() => terminal.shown().includes("ready"))
        terminal.type("\x03")
        assert.deepEqual(await done, {code: 130, signal: "SIGINT"})
        assert.equal(terminal.listening(), 0)
    })

    it("ends at once when its signal aborts, as the page leaves", async () => {
        const terminal = terminalOf(100, 30)
        const leaving = new AbortController()
        const done = runInTerminal({url, protocols: ticketProtocolsOf(tickets.issue()), request: {command: node(`console.log("ready"); setTimeout(() => process.exit(9), 10000)`)}, term: terminal.term, signal: leaving.signal})
        await until(() => terminal.shown().includes("ready"))
        leaving.abort()
        assert.equal(await done, undefined)
        assert.equal(terminal.listening(), 0)
    })

    it("starts nothing when its signal has aborted already", async () => {
        const terminal = terminalOf(100, 30)
        const exit = await runInTerminal({url: runUrl, protocols: ticketProtocolsOf(tickets.issue()), request: {run: "check"}, term: terminal.term, signal: AbortSignal.abort()})
        assert.equal(exit, undefined)
        assert.equal(terminal.shown(), "")
    })

    it("says a command it cannot find, as a shell does", async () => {
        const terminal = terminalOf(100, 30)
        assert.deepEqual(await run(["wayuse-no-such-command"], terminal), {code: 127, message: "wayuse-no-such-command: command not found"})
    })

    // A session that missed the refusal would wait for ever.
    it("resolves to nothing when the WebSocket closes before the command ends", {timeout: 10000}, async () => {
        const terminal = terminalOf(100, 30)
        let opened = false
        const exit = await runInTerminal({url: runUrl, protocols: ticketProtocolsOf("wayuse-no-such-ticket"), request: {run: "check"}, term: terminal.term, onOpen: () => (opened = true)})
        assert.equal(exit, undefined)
        assert.equal(opened, false)
        assert.equal(terminal.listening(), 0)
    })

    it("says how the terminal ended, and what a click does", () => {
        assert.equal(endLineOf({code: 0}), "Exited with 0 · click to choose a command")
        assert.equal(endLineOf({code: 130, signal: "SIGINT"}), "Exited with 130 (SIGINT) · click to choose a command")
        assert.equal(endLineOf(undefined), "Disconnected · click to choose a command")
    })
})
