import assert from "node:assert/strict"
import {after, before, describe, it} from "node:test"
import {resolveConfig} from "../../build/config.ts"
import {type ExecServer, createExecServer, listen, node, receive} from "../../test-utils/exec-server.ts"
import {connect, socketOf, statusOf} from "../../test-utils/ws-client.ts"
import {createUpgradeHandler} from "../upgrade.ts"

const TITLE = "server/terminal/exec-handler.test.ts"

describe(TITLE, () => {
    let host: ExecServer

    before(async () => {
        host = await createExecServer()
    })

    after(() => host.close())

    it("sends the output of the command on the channels of STDOUT and STDERR, and then its exit code", async () => {
        const {channels, exit, close} = await host.exec(node(`process.stdout.write("out"); process.stderr.write("err"); process.exitCode = 3`))
        assert.deepEqual(channels, {1: "out", 2: "err"})
        assert.deepEqual(exit, {code: 3})
        assert.equal(close.code, 1000)
    })

    it("runs the arguments as they are, without a shell", async () => {
        const {channels, exit} = await host.exec(node(`process.stdout.write(JSON.stringify(process.argv.slice(1)))`).concat(["a b", "$HOME", "*"]))
        assert.deepEqual(JSON.parse(channels[1]!), ["a b", "$HOME", "*"])
        assert.deepEqual(exit, {code: 0})
    })

    it("inherits SHELL from the server", async () => {
        const {channels} = await host.exec(node("console.log(JSON.stringify([process.env.SHELL]))"))
        assert.deepEqual(JSON.parse(channels[1]!), [process.env.SHELL ?? null])
    })

    it("runs the command with the environment given to the server, and leaves a variable that is undefined unset", async () => {
        const other = await createExecServer({env: {GREETING: "hello", CLEARED: undefined}})
        try {
            const {channels} = await other.exec(node(`console.log(JSON.stringify([process.env.GREETING, process.env.CLEARED ?? null, process.env.SHELL ?? null]))`))
            assert.deepEqual(JSON.parse(channels[1]!), ["hello", null, null])
        } finally {
            await other.close()
        }
    })

    it("says a command it cannot find as a shell does", async () => {
        const {channels, exit} = await host.exec(["wayuse-no-such-command"])
        assert.deepEqual(channels, {})
        assert.deepEqual(exit, {code: 127, message: "wayuse-no-such-command: command not found"})
    })

    it("runs the command in the directory asked, with PWD telling it", async () => {
        const ws = await connect(`ws://${host.origin}/exec`, ["v1.wayuse", `ticket.${host.tickets.issue()}`])
        const received = receive(ws)
        ws.send(JSON.stringify({command: node(`process.stdout.write(\`\${process.cwd()} \${process.env.PWD}\`)`), cwd: "/"}))
        assert.deepEqual((await received).channels, {1: "/ /"})
    })

    it("says a directory it cannot enter, and a command it cannot find in one it can", async () => {
        const missing = await connect(`ws://${host.origin}/exec`, ["v1.wayuse", `ticket.${host.tickets.issue()}`])
        const fromMissing = receive(missing)
        missing.send(JSON.stringify({command: node(""), cwd: "/wayuse-no-such-directory"}))
        assert.deepEqual((await fromMissing).exit, {code: 126, message: "/wayuse-no-such-directory: no such directory"})

        const file = await connect(`ws://${host.origin}/exec`, ["v1.wayuse", `ticket.${host.tickets.issue()}`])
        const fromFile = receive(file)
        file.send(JSON.stringify({command: node(""), cwd: import.meta.filename}))
        assert.deepEqual((await fromFile).exit, {code: 126, message: `${import.meta.filename}: no such directory`})

        const root = await connect(`ws://${host.origin}/exec`, ["v1.wayuse", `ticket.${host.tickets.issue()}`])
        const fromRoot = receive(root)
        root.send(JSON.stringify({command: ["wayuse-no-such-command"], cwd: "/"}))
        assert.deepEqual((await fromRoot).exit, {code: 127, message: "wayuse-no-such-command: command not found"})
    })

    it("says a command it cannot start, and stays up", async () => {
        const {exit} = await host.exec(["/bin/echo", "x".repeat(4 * 1024 * 1024)])
        assert.deepEqual(exit, {code: 126, message: "/bin/echo: spawn E2BIG"})
    })

    it("says the signal that ended the command", async () => {
        const {exit} = await host.exec(node(`process.kill(process.pid, "SIGTERM")`))
        assert.deepEqual(exit, {code: 143, signal: "SIGTERM"})
    })

    it("closes with 1008 a first message it cannot read", async () => {
        for (const command of [undefined, [], "hostname", [""], [1], ["host\0name"]]) {
            const {exit, close} = await host.exec(command)
            assert.equal(exit, undefined)
            assert.equal(close.code, 1008, JSON.stringify(command))
        }
    })

    it("closes with 1008 a directory that is not an absolute path", async () => {
        for (const cwd of ["tmp", "", 1, ["/"], "/t\0mp"]) {
            const ws = await connect(`ws://${host.origin}/exec`, ["v1.wayuse", `ticket.${host.tickets.issue()}`])
            const received = receive(ws)
            ws.send(JSON.stringify({command: node(""), cwd}))
            const {exit, close} = await received
            assert.equal(exit, undefined)
            assert.equal(close.code, 1008, JSON.stringify(cwd))
        }
    })

    it("closes with 1008 a name it does not take, and says which", async () => {
        // A long name is cut to what the reason of a WebSocket can hold.
        const long = "x".repeat(200)
        for (const [name, reason] of [["workdir", "Unknown parameter: workdir"], [long, `Unknown parameter: ${long}`.slice(0, 120)]]) {
            const ws = await connect(`ws://${host.origin}/exec`, ["v1.wayuse", `ticket.${host.tickets.issue()}`])
            const received = receive(ws)
            ws.send(JSON.stringify({command: node(""), [name!]: "/tmp"}))
            const {exit, close} = await received
            assert.equal(exit, undefined)
            assert.deepEqual(close, {code: 1008, reason})
        }
    })

    it("logs a frame that breaks the protocol, and stays up", async () => {
        const socket = await socketOf(`http://${host.origin}/exec`, `v1.wayuse, ticket.${host.tickets.issue()}`)
        // A client must mask what it sends. This text frame of "hi" is not masked.
        socket.write(Buffer.from([0x81, 0x02, 0x68, 0x69]))

        const until = Date.now() + 5000
        while (!host.lines.some(line => line.startsWith("exec RangeError")) && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 12))
        socket.destroy()
        assert.match(host.lines.join("\n"), /^exec RangeError: Invalid WebSocket frame: MASK must be set$/m)
        assert.deepEqual((await host.exec(node(`process.exitCode = 5`))).exit, {code: 5})
    })

    it("takes a ticket only once, as the relay of wayvnc does", async () => {
        const ticket = host.tickets.issue()
        const ws = await connect(`ws://${host.origin}/exec`, ["v1.wayuse", `ticket.${ticket}`])
        ws.close()
        assert.equal(await statusOf(`http://${host.origin}/exec`, `v1.wayuse, ticket.${ticket}`), 403)
        assert.equal(await statusOf(`http://${host.origin}/exec`), 401)
    })

    it("has no /exec in an image that has no terminal", async () => {
        const other = await listen(await createUpgradeHandler({auth: {audience: "wayuse"}, config: resolveConfig({}, "wayuse.config.ts"), tickets: host.tickets, vncPort: () => 9, log: () => 0}))
        try {
            assert.equal(await statusOf(`http://${other.origin}/exec`, `v1.wayuse, ticket.${host.tickets.issue()}`), 404)
        } finally {
            await new Promise(resolve => other.server.close(resolve))
        }
    })
})
