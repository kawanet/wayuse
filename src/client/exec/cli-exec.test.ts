import assert from "node:assert/strict"
import http from "node:http"
import type net from "node:net"
import {Readable, Writable} from "node:stream"
import {after, before, describe, it} from "node:test"
import {resolveConfig} from "../../build/config.ts"
import {createAuthTickets} from "../../server/auth/auth-ticket.ts"
import {createUpgradeHandler} from "../../server/upgrade.ts"
import type {ImageConfig} from "../../terminal/image-config.ts"
import {createFakeServer} from "../../test-utils/fake-server.ts"
import type {Input, Output} from "../cli-io.ts"
import {runCLI} from "../cli.ts"
import {commandAt} from "./cli-exec.ts"

const TITLE = "client/exec/cli-exec.test.ts"

// A command every host of the tests has: the Node.js that runs them.
const node = (script: string): string[] => [process.execPath, "-e", script]

const errorOf = (code: string) => Object.assign(new Error(`write ${code}`), {code})

// An output that fails at its first write. Node.js tells it to the callback, and then as an error event.
const failingOutput = (code: string) => new Writable({write: (_chunk, _encoding, callback) => callback(errorOf(code))})

const listen = async (config: ImageConfig) => {
    const tickets = createAuthTickets()
    const fake = createFakeServer({config})
    const lines: string[] = []
    const server = http.createServer().on("upgrade", await createUpgradeHandler({config, auth: fake.auth, tickets, vncPort: () => 9, log: line => lines.push(line)}))
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
    const {port} = server.address() as net.AddressInfo

    // An output that writes out at once, unless the test gives one of its own. No STDIN, unless the test gives one.
    const run = async (args: string[], output?: Output, stdin?: Input) => {
        const decoder = new TextDecoder()
        let stdout = ""
        let stderr = ""
        const io = {
            env: {WAYUSE_URL: `http://127.0.0.1:${port}/`, WAYUSE_JWT: fake.jwt},
            stdin,
            stdout: output ?? {
                write: (data: string | Uint8Array, callback?: () => void) => {
                    stdout += typeof data === "string" ? data : decoder.decode(data)
                    callback?.()
                },
            },
            stderr: {
                write: (data: string | Uint8Array, callback?: () => void) => {
                    stderr += typeof data === "string" ? data : decoder.decode(data)
                    callback?.()
                },
            },
            fetch: fake.fetch,
        }
        const code = await runCLI(args, io)
        return {code, stdout, stderr}
    }

    const close = () => new Promise(resolve => server.close(resolve))
    return {run, close, lines}
}

describe(TITLE, () => {
    describe("in an image with a terminal", () => {
        let server: Awaited<ReturnType<typeof listen>>

        before(async () => {
            server = await listen(resolveConfig({terminal: {exec: {}}}, "wayuse.config.ts"))
        })

        after(() => server.close())

        it("requires a TTY and one name to start a named command", async () => {
            const named = await server.run(["run", "bash"])
            assert.equal(named.code, 95)
            assert.equal(named.stderr, "the input device is not a TTY\n")
            assert.equal((await server.run(["run", "bash", "extra"])).code, 95)
        })

        it("writes the output of the command to its own, and exits with its exit code", async () => {
            const {code, stdout, stderr} = await server.run(["exec", ...node(`process.stdout.write("out\\n"); process.stderr.write("err\\n"); process.exitCode = 3`)])
            assert.equal(code, 3)
            assert.equal(stdout, "out\n")
            assert.equal(stderr, "err\n")
        })

        it("ends the STDIN of the command when it has none to send", async () => {
            const {code, stdout} = await server.run(["exec", ...node(`process.stdin.on("end", () => process.stdout.write("end")).resume()`)])
            assert.equal(code, 0)
            assert.equal(stdout, "end")
        })

        it("passes its STDIN to the command, and then its end", async () => {
            const stdin = Readable.from([Buffer.from("std"), Buffer.from("in")])
            const {code, stdout} = await server.run(["exec", ...node(`process.stdin.pipe(process.stdout)`)], undefined, stdin)
            assert.equal(code, 0)
            assert.equal(stdout, "stdin")
        })

        it("holds its STDIN while the command is slow to read it, and then passes the whole of it", async () => {
            const size = 8 * 1024 * 1024
            const chunk = Buffer.alloc(64 * 1024)
            let pulled = 0
            const stdin = Readable.from((function* () {
                for (; pulled < size; pulled += chunk.length) yield chunk
            })())
            const done = server.run(["exec", ...node(`setTimeout(() => { let n = 0; process.stdin.on("data", chunk => n += chunk.length).on("end", () => console.log(String(n))) }, 1000)`)], undefined, stdin)

            // The command reads nothing for a second. Left free, the STDIN would all be sent well within this.
            await new Promise(resolve => setTimeout(resolve, 500))
            assert.ok(pulled < size / 2, `${pulled} bytes`)

            const {code, stdout} = await done
            assert.equal(code, 0)
            assert.equal(stdout, `${size}\n`)
        })

        it("stops reading its STDIN once the command has ended", async () => {
            const stdin = new Readable({read: () => void stdin.push(Buffer.alloc(1024))})
            const {code} = await server.run(["exec", ...node(`process.exitCode = 3`)], undefined, stdin)
            assert.equal(code, 3)
            assert.equal(stdin.isPaused(), true)
            assert.equal(stdin.listenerCount("data"), 0)
        })

        it("says a STDIN it cannot read, and exits with 95", async () => {
            const stdin = new Readable({read: () => void stdin.destroy(new Error("read EISDIR"))})
            const {code, stderr} = await server.run(["exec", ...node(`process.stdin.resume()`)], undefined, stdin)
            assert.equal(code, 95)
            assert.equal(stderr, "read EISDIR\n")
        })

        it("leaves the options after the command to that command", async () => {
            // The first -- ends the options of Node.js itself.
            const {code, stdout} = await server.run(["exec", ...node(`console.log(JSON.stringify(process.argv.slice(1)))`), "--", "--help", "-o", "x", "--", "y"])
            assert.equal(code, 0)
            assert.deepEqual(JSON.parse(stdout), ["--help", "-o", "x", "--", "y"])
        })

        it("runs the command in the directory of -w or --workdir", async () => {
            const script = node(`process.stdout.write(process.cwd())`)
            assert.equal((await server.run(["exec", "-w", "/", ...script])).stdout, "/")
            assert.equal((await server.run(["exec", "--workdir=/", ...script])).stdout, "/")
        })

        it("says a command it cannot find, and exits as a shell does", async () => {
            const {code, stdout, stderr} = await server.run(["exec", "wayuse-no-such-command"])
            assert.equal(code, 127)
            assert.equal(stdout, "")
            assert.equal(stderr, "wayuse-no-such-command: command not found\n")
        })

        it("asks the server for a pause while its own output is slow", async () => {
            const size = 8 * 1024 * 1024
            let bytes = 0
            let held: (() => void)[] | undefined = []
            const output = {
                write: (data: string | Uint8Array, callback?: () => void) => {
                    bytes += data.length
                    if (held) held.push(() => callback?.())
                    else callback?.()
                },
            }
            const done = server.run(["exec", ...node(`process.stdout.write("x".repeat(${size}))`)], output)

            const until = Date.now() + 5000
            while (bytes < 1024 * 1024 && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 12))
            // A command left free writes it all and exits well within this.
            await new Promise(resolve => setTimeout(resolve, 300))
            assert.ok(bytes >= 1024 * 1024 && bytes < size, `${bytes} bytes`)

            for (const callback of held) callback()
            held = undefined
            assert.equal((await done).code, 0)
            assert.equal(bytes, size)
        })

        it("ends as SIGPIPE ends a command when its output closes first, and hangs up on the command", async () => {
            const from = server.lines.length
            const {code, stderr} = await server.run(["exec", ...node(`setInterval(() => process.stdout.write("x"), 1)`)], failingOutput("EPIPE"))
            assert.equal(code, 141)
            assert.equal(stderr, "")

            const until = Date.now() + 5000
            while (!server.lines.slice(from).some(line => / exited /.test(line)) && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 12))
            assert.match(server.lines.slice(from).join("\n"), /^exec .+ exited SIGHUP \d+ ms$/m)
        })

        it("waits for its output to be out, and exits with 141 when the reader leaves before then", async () => {
            const held: ((error?: Error) => void)[] = []
            const output = new Writable({write: (_chunk, _encoding, callback) => void held.push(callback)})
            let ended = false
            const done = server.run(["exec", ...node(`process.stdout.write("x")`)], output).finally(() => (ended = true))

            const until = Date.now() + 5000
            while (!held.length && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 12))
            // The command exits, and the WebSocket closes, well within this.
            await new Promise(resolve => setTimeout(resolve, 300))
            assert.equal(ended, false)

            held[0]!(errorOf("EPIPE"))
            assert.equal((await done).code, 141)
        })

        it("leaves no listener on its output once it ends", async () => {
            const output = new Writable({write: (_chunk, _encoding, callback) => callback()})
            assert.equal((await server.run(["exec", ...node(`process.stdout.write("x")`)], output)).code, 0)
            assert.equal(output.listenerCount("error"), 0)
        })

        it("says any other failure of its output, and exits with 95", async () => {
            const {code, stderr} = await server.run(["exec", ...node(`process.stdout.write("x")`)], failingOutput("ENOSPC"))
            assert.equal(code, 95)
            assert.equal(stderr, "write ENOSPC\n")
        })

        it("ends without a command in the reason, where the help is and exit code 95", async () => {
            const {code, stderr} = await server.run(["exec"])
            assert.equal(code, 95)
            assert.match(stderr, /^exec takes a command\nwayuse \S+\. Run "wayuse exec --help"/)
        })
    })

    it("reports the disabled command even when the other one is enabled", async () => {
        const execOnly = await listen(resolveConfig({terminal: {exec: {}}}, "wayuse.config.ts"))
        const runOnly = await listen(resolveConfig({terminal: {run: {test: {command: "true"}}}}, "wayuse.config.ts"))
        try {
            assert.match((await execOnly.run(["run"])).stderr, /terminal\.run is not enabled/)
            assert.match((await runOnly.run(["exec", "hostname"])).stderr, /terminal\.exec is not enabled/)
            assert.equal((await runOnly.run(["run"])).stdout, "test\n")
        } finally {
            await execOnly.close()
            await runOnly.close()
        }
    })

    it("says so when the image runs no command", async () => {
        const server = await listen(resolveConfig({}, "wayuse.config.ts"))
        try {
            for (const args of [["exec", "hostname"], ["run"]]) {
                const {code, stderr} = await server.run(args)
                assert.equal(code, 95)
                assert.equal(stderr, `terminal.${args[0]} is not enabled in this image\n`)
            }
        } finally {
            await server.close()
        }
    })

    it("finds where the command starts after exec and its options", () => {
        const options = {workdir: {type: "string"}, tty: {type: "boolean", short: "t"}} as const
        assert.equal(commandAt(["ls", "-l"], options), 0)
        assert.equal(commandAt(["-t", "ls"], options), 1)
        assert.equal(commandAt(["--workdir", "/tmp", "ls", "--workdir", "x"], options), 2)
        assert.equal(commandAt(["--", "--help"], options), 1)

        // Without a command, every argument is an option of exec.
        assert.equal(commandAt(["--help"], options), 1)
        assert.equal(commandAt([], options), 0)
    })
})
