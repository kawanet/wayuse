import assert from "node:assert/strict"
import {mkdtemp, readFile, rm, writeFile} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {Readable} from "node:stream"
import {describe, it} from "node:test"
import {createRun} from "../test-utils/cli-run.ts"
import {PNG_SIGNATURE, createFakeServer} from "../test-utils/fake-server.ts"
import type {CLIIO, Env} from "./cli-io.ts"
import {runCLI} from "./cli.ts"

const TITLE = "client/cli.test.ts"

describe(TITLE, () => {
    const server = createFakeServer()

    const run = createRun(server)

    it("prints what an API returns as indented JSON", async () => {
        const {code, stdout} = await run(["slot", "list"])
        assert.equal(code, 0)
        assert.match(stdout, /^\[\n  \{\n    "id": "HEADLESS-1",/)
        assert.deepEqual(JSON.parse((await run(["config"])).stdout), server.config)
        assert.equal(JSON.parse((await run(["auth", "me"])).stdout).sub, "user@example.test")
        assert.equal(JSON.parse((await run(["slot", "show", "--slot", "HEADLESS-2"])).stdout).id, "HEADLESS-2")
    })

    it("writes a capture to STDOUT as bytes, or to the file -o names", async () => {
        const {out} = await run(["slot", "capture", "--slot", "HEADLESS-1"])
        assert.deepEqual(Buffer.from(out[0] as Uint8Array), PNG_SIGNATURE)
        assert.deepEqual((await run(["slot", "capture", "-o", "-"])).out, out)

        const dir = await mkdtemp(join(tmpdir(), "wayuse-"))
        try {
            const file = join(dir, "shot.png")
            await writeFile(file, "old")
            const saved = await run(["slot", "capture", "--slot", "HEADLESS-1", "-o", file])
            assert.equal(saved.stdout, "")
            assert.deepEqual(await readFile(file), PNG_SIGNATURE)
        } finally {
            await rm(dir, {recursive: true, force: true})
        }
    })

    it("fails to write where a slash follows the name of a file, and leaves the file as it is", async () => {
        const dir = await mkdtemp(join(tmpdir(), "wayuse-"))
        try {
            const file = join(dir, "shot.png")
            await writeFile(file, "old")
            const absolute = await run(["slot", "capture", "--slot", "HEADLESS-1", "-o", `${file}/`])
            assert.notEqual(absolute.code, 0)
            const relative = await createRun(server, {cwd: dir})(["slot", "capture", "--slot", "HEADLESS-1", "-o", "shot.png/"])
            assert.notEqual(relative.code, 0)
            assert.equal(await readFile(file, "utf8"), "old")
        } finally {
            await rm(dir, {recursive: true, force: true})
        }
    })

    it("writes Chrome captures and HTML to stdout for -o -", async () => {
        for (const command of ["capture", "html"]) {
            const out: (string | Uint8Array)[] = []
            const io = {env: {}, stdout: {write: (data: string | Uint8Array) => out.push(data)}, stderr: {write: () => 0}, fetch: async () => new Response("body")}
            assert.equal(await runCLI(["chrome", command, "--tab", "T", "-o", "-"], io), 0)
            assert.equal(Buffer.from(out[0]!).toString(), "body")
        }
    })

    it("takes the first screen when no slot is named", async () => {
        assert.equal(JSON.parse((await run(["slot", "show"])).stdout).id, "HEADLESS-1")
        assert.deepEqual(Buffer.from((await run(["slot", "capture"])).out[0] as Uint8Array), PNG_SIGNATURE)
    })

    // The ticket says nothing of the screen, so the command is what names it, and only in the URL.
    it("prints a ticket beside the WebSocket's URL of the screen", async () => {
        const {code, stdout} = await run(["slot", "vnc"])
        assert.equal(code, 0)

        const {url, protocols, expires_in: expiresIn} = JSON.parse(stdout) as {url: string, protocols: string[], expires_in: number}
        assert.equal(url, "ws://127.0.0.1:9580/wayvnc/HEADLESS-1")
        assert.equal(JSON.parse((await run(["slot", "vnc", "--slot", "HEADLESS-2"])).stdout).url, "ws://127.0.0.1:9580/wayvnc/HEADLESS-2")
        assert.equal(expiresIn, 30)
        assert.match(protocols.join(" "), /^v1\.wayuse ticket\.[0-9a-f-]{36}$/)
    })

    it("checks the arguments of a command before it calls the server", async () => {
        for (const args of [["chrome", "open"], ["chrome", "open", "about:blank", "--size", "1280"], ["chrome", "open", "about:blank", "--detach", "--max-time", "500"], ["chrome", "click", "10"], ["chrome", "click", "a", "b", "--tab", "x"], ["chrome", "eval", "--tab", "x"], ["slot", "click", "1"], ["slot", "key"], ["slot", "resize"], ["slot", "resize", "1280"], ["slot", "resize", "1280", "960"], ["clipboard", "set"]]) {
            const {code, stderr} = await run(args)
            assert.equal(code, 95, args.join(" "))
            assert.match(stderr, /^(chrome \w+|slot \w+|clipboard set|--size) takes /, args.join(" "))
        }
    })

    it("puts STDIN on the clipboard as it is, with its line breaks", async () => {
        const sent: unknown[] = []
        const fetch: CLIIO["fetch"] = async (_url, init) => Response.json({sent: sent.push(JSON.parse(String(init?.body)))})
        const code = await runCLI(["clipboard", "set"], {env: {}, stdin: Readable.from(["two\n", "lines\n"]), stdout: {write: () => 0}, stderr: {write: () => 0}, fetch})
        assert.equal(code, 0)
        assert.deepEqual(sent, [{text: "two\nlines\n"}])
    })

    it("sends the options of chrome open --detach as the items of the body", async () => {
        const sent: unknown[] = []
        const fetch: CLIIO["fetch"] = async (_url, init) => Response.json({sent: sent.push([init?.method, JSON.parse(String(init?.body))])})
        const io = {env: {}, stdout: {write: () => 0}, stderr: {write: () => 0}, fetch}
        assert.equal(await runCLI(["chrome", "open", "about:blank", "--detach"], io), 0)
        assert.equal(await runCLI(["chrome", "open", "about:blank", "--detach", "--replace", "--tab", "@phone", "--device", "phone"], io), 0)
        assert.equal(await runCLI(["chrome", "open", "about:blank", "--detach", "--size", "800x600"], io), 0)
        assert.deepEqual(sent, [["POST", {url: "about:blank"}], ["POST", {url: "about:blank", replace: true, tab: "@phone", device: "phone"}], ["POST", {url: "about:blank", width: 800, height: 600}]])
    })

    it("sends the size of slot resize as the two items of the body", async () => {
        const sent: unknown[] = []
        const fetch: CLIIO["fetch"] = async (url, init) => Response.json({sent: sent.push([init?.method, new URL(String(url)).pathname, JSON.parse(String(init?.body))])})
        const io = {env: {}, stdout: {write: () => 0}, stderr: {write: () => 0}, fetch}
        assert.equal(await runCLI(["slot", "resize", "1600x1000", "--slot", "HEADLESS-2"], io), 0)
        assert.deepEqual(sent, [["POST", "/slot/HEADLESS-2/resize", {width: 1600, height: 1000}]])
    })

    it("sends the event of chrome open --wait under its own name", async () => {
        const sent: unknown[] = []
        const fetch: CLIIO["fetch"] = async (_url, init) => Response.json({sent: sent.push(JSON.parse(String(init?.body)))})
        const io = {env: {}, stdout: {write: () => 0}, stderr: {write: () => 0}, fetch}
        assert.equal(await runCLI(["chrome", "open", "about:blank", "--detach", "--wait", "networkAlmostIdle"], io), 0)
        assert.deepEqual(sent, [{url: "about:blank", wait: "networkAlmostIdle"}])
    })

    it("sends --wait in the query of what reads a tab, and in the body of a click and an eval", async () => {
        const sent: unknown[] = []
        const fetch: CLIIO["fetch"] = async (url, init) => {
            sent.push([init?.method ?? "GET", new URL(String(url)).pathname.split("/").pop() + new URL(String(url)).search, init?.body ? JSON.parse(String(init.body)) : undefined])
            return Response.json({result: {type: "undefined"}})
        }
        const io = {env: {}, stdout: {write: () => 0}, stderr: {write: () => 0}, fetch}
        for (const args of [["show"], ["capture"], ["html"], ["html", "--selector", "main"], ["click", "1", "2"], ["click", "--selector", "#a"], ["eval", "go()"]]) {
            assert.equal(await runCLI(["chrome", ...args, "--tab", "T", "--wait", "networkIdle"], io), 0, args.join(" "))
        }
        assert.deepEqual(sent, [
            ["GET", "T?wait=networkIdle", undefined],
            ["GET", "capture.jpg?wait=networkIdle", undefined],
            ["GET", "capture.html?wait=networkIdle", undefined],
            ["GET", "capture.html?selector=main&wait=networkIdle", undefined],
            ["POST", "click", {x: 1, y: 2, wait: "networkIdle"}],
            ["POST", "click", {selector: "#a", wait: "networkIdle"}],
            ["POST", "evaluate", {expression: "go()", wait: "networkIdle"}],
        ])
    })

    it("sends every --wait, as a list in a body and one by one in a query", async () => {
        const sent: unknown[] = []
        const fetch: CLIIO["fetch"] = async (url, init) => Response.json({sent: sent.push(init?.body ? JSON.parse(String(init.body)).wait : new URL(String(url)).search)})
        const io = {env: {}, stdout: {write: () => 0}, stderr: {write: () => 0}, fetch}
        for (const args of [["open", "about:blank", "--detach"], ["click", "1", "2", "--tab", "T"], ["show", "--tab", "T"], ["capture", "--tab", "T", "--height", "960"]]) {
            assert.equal(await runCLI(["chrome", ...args, "--wait", "load", "--wait", "3000"], io), 0, args.join(" "))
        }
        assert.deepEqual(sent, [["load", "3000"], ["load", "3000"], "?wait=load&wait=3000", "?height=960&wait=load&wait=3000"])
    })

    it("sends the height or the selector of chrome capture in the query, ahead of the wait", async () => {
        const sent: string[] = []
        const fetch: CLIIO["fetch"] = async url => Response.json({sent: sent.push(new URL(String(url)).search)})
        const io = {env: {}, stdout: {write: () => 0}, stderr: {write: () => 0}, fetch}
        assert.equal(await runCLI(["chrome", "capture", "--tab", "T", "--height", "960-1920", "--wait", "500"], io), 0)
        assert.equal(await runCLI(["chrome", "capture", "--tab", "T", "--selector", "a > #b", "--wait", "500"], io), 0)
        assert.deepEqual(sent, ["?height=960-1920&wait=500", "?selector=a+%3E+%23b&wait=500"])
    })

    it("evaluates what STDIN gives for an expression of -, as it is", async () => {
        const sent: unknown[] = []
        const fetch: CLIIO["fetch"] = async (_url, init) => Response.json({result: {type: "number", value: sent.push(JSON.parse(String(init?.body)))}})
        const io = {env: {}, stdout: {write: () => 0}, stderr: {write: () => 0}, fetch}
        assert.equal(await runCLI(["chrome", "eval", "-", "--tab", "T"], {...io, stdin: Readable.from(["const a = 1\n", "a + 1\n"])}), 0)
        assert.deepEqual(sent, [{expression: "const a = 1\na + 1\n"}])
        assert.equal(await runCLI(["chrome", "eval", "-", "--tab", "T"], {...io, stdin: Readable.from([])}), 95)
        assert.equal(sent.length, 1)
    })

    it("refuses a text for the clipboard as an argument, and a terminal to read it from", async () => {
        const fetch = async (): Promise<Response> => {
            throw new Error("the server was called")
        }
        for (const [args, stdin] of [[["clipboard", "set", "text"], Readable.from(["piped"])], [["clipboard", "set"], Object.assign(Readable.from([]), {isTTY: true})]] as const) {
            const err: string[] = []
            const code = await runCLI([...args], {env: {}, stdin, stdout: {write: () => 0}, stderr: {write: data => err.push(String(data))}, fetch})
            assert.equal(code, 95, args.join(" "))
            assert.match(err.join(""), /^clipboard set takes the text on STDIN/, args.join(" "))
        }
    })

    it("reports the server's refusal in one line, with exit code 95", async () => {
        assert.deepEqual(await run(["slot", "list"], {}), {code: 95, out: [], stdout: "", stderr: "401 invalid token\n"})
        assert.equal((await run(["slot", "show", "--slot", "HEADLESS-9"])).stderr, "404 Slot not found: HEADLESS-9\n")
        assert.equal((await run(["slot", "vnc", "--slot", "HEADLESS-9"])).stderr, "404 Slot not found: HEADLESS-9\n")
    })

    it("reports a server it cannot reach in one line, with exit code 95", async () => {
        const out: string[] = []
        const fetch = async (): Promise<Response> => {
            throw new TypeError("fetch failed", {cause: new Error("connect ECONNREFUSED 127.0.0.1:9580")})
        }
        const code = await runCLI(["slot", "list"], {env: {}, stdout: {write: () => undefined}, stderr: {write: data => out.push(String(data))}, fetch})
        assert.deepEqual({code, out}, {code: 95, out: ["connect ECONNREFUSED 127.0.0.1:9580\n"]})
    })

    it("ends wrong arguments in the reason, where the help is, and exit code 95", async () => {
        for (const args of [["nosuch"], ["slot", "nosuch"], ["jwt", "nosuch"], ["jwt", "sign"], ["--nosuch"]]) {
            const {code, stdout, stderr} = await run(args)
            assert.equal(code, 95, args.join(" "))
            assert.equal(stdout, "")
            assert.match(stderr, /^.+\nwayuse \S+\. Run "wayuse( \S+)? --help" for (the commands|its usage)\.\n$/, args.join(" "))
        }
    })

    it("prints the usage without a command, and exits 95", async () => {
        const {code, stdout, stderr} = await run([])
        assert.equal(code, 95)
        assert.equal(stdout, "")
        assert.match(stderr, /^Usage: wayuse <command>/)
    })

    it("takes what the environment lacks from the file --env-file names", async () => {
        const dir = await mkdtemp(join(tmpdir(), "wayuse-"))
        try {
            const file = join(dir, ".env")
            await writeFile(file, `WAYUSE_JWT=${server.jwt}\n`)

            // Nothing is exported here, so the token comes from the file alone.
            const env: Env = {}
            const {code, stdout} = await run(["--env-file", file, "auth", "me"], env)
            assert.equal(code, 0)
            assert.equal(JSON.parse(stdout).sub, "user@example.test")

            // The environment it was given is the caller's: the token of the file is not written back into it.
            assert.deepEqual(env, {})

            // What the environment carries wins, and this token the server refuses.
            const {code: refused} = await run(["--env-file", file, "auth", "me"], {WAYUSE_JWT: "nonsense"})
            assert.equal(refused, 95)
        } finally {
            await rm(dir, {recursive: true, force: true})
        }
    })

    // The arguments are well formed, so the usage would only bury the one line that matters.
    it("ends a file it cannot read in that line alone, with exit code 95", async () => {
        const missing = join(tmpdir(), "wayuse-nosuch", ".env")
        const {code, stdout, stderr} = await run(["--env-file", missing, "auth", "me"], {})
        assert.deepEqual({code, stdout, stderr}, {code: 95, stdout: "", stderr: `${missing}: not found\n`})
    })

    it("prints the usage and the version", async () => {
        assert.match((await run(["--help"])).stdout, /^Usage: wayuse <command>/)
        assert.match((await run(["-v"])).stdout, /^wayuse \d+\.\d+\.\d+\n$/)
    })
})
