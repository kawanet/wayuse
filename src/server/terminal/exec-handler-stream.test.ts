import assert from "node:assert/strict"
import {after, before, describe, it} from "node:test"
import {STDIN, frameOf} from "../../api/exec-protocol.ts"
import {type ExecServer, createExecServer, node, receive} from "../../test-utils/exec-server.ts"
import {connect} from "../../test-utils/ws-client.ts"

const TITLE = "server/terminal/exec-handler-stream.test.ts"

describe(TITLE, () => {
    let host: ExecServer

    before(async () => {
        host = await createExecServer()
    })

    after(() => host.close())

    it("hangs up on the command when the client leaves", async () => {
        const ws = await connect(`ws://${host.origin}/exec`, ["v1.wayuse", `ticket.${host.tickets.issue()}`])
        const ready = new Promise(resolve => ws.addEventListener("message", resolve, {once: true}))
        ws.send(JSON.stringify({command: node(`process.stdout.write("ready"); setInterval(() => {}, 1000)`)}))
        await ready
        ws.close()

        const until = Date.now() + 5000
        while (!host.lines.some(line => / exited SIGHUP /.test(line)) && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 12))
        assert.match(host.lines.join("\n"), /^exec .+ exited SIGHUP \d+ ms$/m)
    })

    it("hangs up on what the command has started too, when the client leaves", async () => {
        const from = host.lines.length
        const ws = await connect(`ws://${host.origin}/exec`, ["v1.wayuse", `ticket.${host.tickets.issue()}`])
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

        // The log line of this command comes after its processes are gone, so it would be taken for the line of the next test.
        while (!host.lines.slice(from).some(line => / exited /.test(line)) && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 12))
        assert.match(host.lines.slice(from).join("\n"), /^exec \/bin\/sh exited SIGHUP \d+ ms$/m)
    })

    it("closes the output of a command that ignores the hangup, which then fails to write", async () => {
        const from = host.lines.length
        const ws = await connect(`ws://${host.origin}/exec`, ["v1.wayuse", `ticket.${host.tickets.issue()}`])
        const ready = new Promise(resolve => ws.addEventListener("message", resolve, {once: true}))
        ws.send(JSON.stringify({command: node(`process.on("SIGHUP", () => {}); setInterval(() => process.stdout.write("x"), 1)`)}))
        await ready
        ws.close()

        // Node.js ignores SIGPIPE, and ends with 1 at a write to a closed pipe.
        const until = Date.now() + 5000
        while (!host.lines.slice(from).some(line => / exited /.test(line)) && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 12))
        assert.match(host.lines.slice(from).join("\n"), /^exec .+ exited 1 \d+ ms$/m)
    })

    it("holds the output back while the client asks for a pause", async () => {
        const size = 4 * 1024 * 1024
        const ws = await connect(`ws://${host.origin}/exec`, ["v1.wayuse", `ticket.${host.tickets.issue()}`])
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
        const ws = await connect(`ws://${host.origin}/exec`, ["v1.wayuse", `ticket.${host.tickets.issue()}`])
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
        const ws = await connect(`ws://${host.origin}/exec`, ["v1.wayuse", `ticket.${host.tickets.issue()}`])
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
        const ws = await connect(`ws://${host.origin}/exec`, ["v1.wayuse", `ticket.${host.tickets.issue()}`])
        const received = receive(ws)
        ws.send(JSON.stringify({command: node(`process.exitCode = 4`)}))
        const chunk = new Uint8Array(64 * 1024)
        for (let i = 0; i < 16; i++) ws.send(frameOf(STDIN, chunk))

        assert.deepEqual((await received).exit, {code: 4})
        assert.deepEqual((await host.exec(node(`process.exitCode = 5`))).exit, {code: 5})
    })

    it("closes the STDIN of a command that ignores the hangup, which then reads its end", async () => {
        const from = host.lines.length
        const ws = await connect(`ws://${host.origin}/exec`, ["v1.wayuse", `ticket.${host.tickets.issue()}`])
        const ready = new Promise(resolve => ws.addEventListener("message", resolve, {once: true}))
        // It gives up after a while, so a broken test leaves no process behind.
        ws.send(JSON.stringify({command: node(`process.on("SIGHUP", () => {}); process.stdin.on("end", () => process.exit(7)).resume(); process.stdout.write("ready"); setTimeout(() => process.exit(9), 10000)`)}))
        await ready
        ws.close()

        const until = Date.now() + 5000
        while (!host.lines.slice(from).some(line => / exited /.test(line)) && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 12))
        assert.match(host.lines.slice(from).join("\n"), /^exec .+ exited 7 \d+ ms$/m)
    })
})
