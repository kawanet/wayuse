import assert from "node:assert/strict"
import {mkdtemp, rm, writeFile} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {describe, it} from "node:test"
import {generateKeyPair} from "../jwt/jwt-sign.ts"
import {runCLI} from "./cli.ts"

const TITLE = "client/cli-options.test.ts"

describe(TITLE, () => {
    const run = async (args: string[], env: Record<string, string | undefined> = {}, cwd?: string) => {
        const out: (string | Uint8Array)[] = []
        const err: string[] = []
        const fetch = () => Promise.reject(new Error("the server was called"))
        const code = await runCLI(args, {env, cwd, fetch, stdout: {write: data => out.push(data)}, stderr: {write: data => err.push(String(data))}})
        return {code, stdout: out.join(""), stderr: err.join("")}
    }

    it("rejects options belonging to other subcommands before calling the server", async () => {
        const cases: [string[], string][] = [
            [["auth", "me", "--tab", "T"], "--tab"],
            [["config", "--slot", "HEADLESS-2"], "--slot"],
            [["status", "--sub", "alice"], "--sub"],
            [["clipboard", "get", "--output", "out.png"], "--output"],
            [["slot", "list", "--tab", "T"], "--tab"],
            [["slot", "show", "--size", "800x600"], "--size"],
            [["slot", "capture", "-t"], "-t"],
            [["chrome", "list", "--tty"], "--tty"],
            [["chrome", "open", "https://example.test", "--sub", "alice"], "--sub"],
            [["jwt", "keygen", "--tab", "T"], "--tab"],
            [["jwt", "sign", "--slot", "HEADLESS-2"], "--slot"],
            [["exec", "--slot", "HEADLESS-2", "ls"], "--slot"],
            [["exec", "--tab=T", "ls"], "--tab"],
        ]

        for (const [args, option] of cases) {
            const {code, stdout, stderr} = await run(args)
            assert.equal(code, 95, args.join(" "))
            assert.equal(stdout, "", args.join(" "))
            assert.match(stderr, new RegExp(`^Unknown option '${option}'`), args.join(" "))
            assert.match(stderr, new RegExp(`\\nwayuse \\S+\\. Run "wayuse ${args[0]} --help"`), args.join(" "))
        }
    })

    it("rejects an option of another chrome command before calling the server", async () => {
        const cases: [string[], string][] = [
            [["list", "--tab", "T"], "tab"],
            [["open", "https://example.test", "--button", "button3"], "button"],
            [["capture", "--slot", "HEADLESS-2"], "slot"],
            [["html", "--size", "800x600"], "size"],
            [["cookie", "get", "sid", "-o", "sid.txt"], "output"],
            [["inspect", "--wait", "load"], "wait"],
        ]
        for (const [args, option] of cases) {
            const {code, stdout, stderr} = await run(["chrome", ...args])
            assert.equal(code, 95, args.join(" "))
            assert.equal(stdout, "", args.join(" "))
            assert.match(stderr, new RegExp(`^chrome ${args[0]} takes no --${option}\\n`), args.join(" "))
        }
        const open = async (...args: string[]) => (await run(["chrome", "open", "https://example.test", ...args])).stderr.split("\n")[0]
        assert.equal(await open("--viewport", "393x852x2"), "chrome open takes --viewport with --hold-window alone")
        assert.equal(await open("--new-window", "--user-agent", "x"), "chrome open takes --user-agent with --hold-window alone")
        assert.equal(await open("--max-time", "500"), "chrome open takes --max-time with --hold-window alone")
        assert.equal(await open("--hold-window", "--new-window"), "--hold-window takes no --new-window")
        for (const viewport of ["393", "393x852x", "393x852x1.2.3", ""]) assert.equal(await open("--hold-window", "--viewport", viewport), `--viewport takes <width>x<height>[x<scale>]: ${viewport}`)
        assert.equal(await open("--hold-window", "--max-time", "1.5"), "--max-time takes milliseconds: 1.5")
        assert.match((await run(["chrome", "toString", "--tab", "T"])).stderr, /^unknown command: chrome toString\n/)
    })

    it("rejects Object.prototype property names as unknown commands", async () => {
        const {code, stdout, stderr} = await run(["toString"])
        assert.equal(code, 95)
        assert.equal(stdout, "")
        assert.match(stderr, /^unknown command: toString\nwayuse \S+\. Run "wayuse --help"/)
    })

    it("applies --env-file in order, including names starting with -", async () => {
        const dir = await mkdtemp(join(tmpdir(), "wayuse-cli-options-"))
        const {privateKey} = generateKeyPair()
        const first = join(dir, "first.env")
        const second = "-second.env"
        const third = join(dir, "third.env")

        try {
            await writeFile(first, `WAYUSE_JWT_PRIVATE_KEY=${privateKey}\nWAYUSE_URL=http://first.test/\n`)
            await writeFile(join(dir, second), "WAYUSE_URL=http://second.test/\n")
            await writeFile(third, "WAYUSE_URL=http://third.test/\n")

            const callerEnv: Record<string, string | undefined> = {}
            const dashFirst = await run(["--env-file", first, `--env-file=${second}`, "jwt", "sign", "--sub", "alice", "--format", "url"], callerEnv, dir)
            assert.equal(dashFirst.code, 0)
            assert.equal(dashFirst.stderr, "")
            assert.equal("WAYUSE_JWT_PRIVATE_KEY" in callerEnv, false)
            assert.match(dashFirst.stdout, /^http:\/\/second\.test\/console\/#!\?jwt=/)

            const afterWins = await run(["--env-file", first, `--env-file=${second}`, "--env-file", third, "jwt", "sign", "--sub", "alice", "--format", "url"], callerEnv, dir)
            assert.equal(afterWins.code, 0)
            assert.equal(afterWins.stderr, "")
            assert.match(afterWins.stdout, /^http:\/\/third\.test\/console\/#!\?jwt=/)
        } finally {
            await rm(dir, {recursive: true, force: true})
        }
    })
})
