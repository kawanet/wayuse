import assert from "node:assert/strict"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {describe, it} from "node:test"
import {createFakeServer} from "../test-utils/fake-server.ts"
import type {CLIIO, Env} from "./cli-io.ts"
import {runCLI} from "./cli.ts"

const TITLE = "client/cli-package.test.ts"

describe(TITLE, () => {
    const server = createFakeServer()

    const run = async (args: string[], env: Env = {WAYUSE_JWT: server.jwt}, load?: CLIIO["load"]) => {
        const out: (string | Uint8Array)[] = []
        const err: string[] = []
        const code = await runCLI(args, {env, stdout: {write: data => out.push(data)}, stderr: {write: data => err.push(String(data))}, fetch: server.fetch, load})
        return {code, out, stdout: out.join(""), stderr: err.join("")}
    }

    it("hands what follows build to the package of that name, and returns its exit code", async () => {
        const seen: unknown[] = []
        const err: string[] = []
        const io = {env: {}, stdout: {write: () => 0}, stderr: {write: (data: string) => err.push(data)}}
        const load = async (name: string) => ({CLI: async ({args}: {args: string[]}) => seen.push(name, args) + 5})
        assert.equal(await runCLI(["build", "-c", "my.config.ts", "-o", "out"], {...io, load}), 7)
        assert.deepEqual(seen, ["@wayuse/build", ["-c", "my.config.ts", "-o", "out"]])
        assert.deepEqual(err, [])
    })

    // The option is the other package's too, and the file is for it to read, not for this one.
    it("hands --env-file after the command to the package, and reads no file of its own", async () => {
        const seen: unknown[] = []
        const env: Env = {}
        const missing = join(tmpdir(), "wayuse-nosuch", ".env")
        const load = async (name: string) => ({CLI: async ({args}: {args: string[]}) => seen.push(name, args)})
        await runCLI(["build", "--env-file", missing, "-d", "out"], {env, stdout: {write: () => 0}, stderr: {write: () => 0}, load})
        assert.deepEqual(seen, ["@wayuse/build", ["--env-file", missing, "-d", "out"]])
        assert.deepEqual(env, {})
    })

    it("takes a command it does not have as the package of that name", async () => {
        const seen: unknown[] = []
        const io = {env: {}, stdout: {write: () => 0}, stderr: {write: () => 0}}
        const load = async (name: string) => ({CLI: async ({args}: {args: string[]}) => seen.push(name, args)})
        assert.equal(await runCLI(["firefox", "open", "--new"], {...io, load}), 2)
        assert.deepEqual(seen, ["@wayuse/firefox", ["open", "--new"]])
    })

    it("names the package that is not installed, and prints the usage", async () => {
        const {code, stderr} = await run(["build"], {}, async name => {
            throw Object.assign(new Error(`Cannot find package '${name}' imported from /app/wayuse.js`), {code: "ERR_MODULE_NOT_FOUND"})
        })
        assert.equal(code, 95)
        assert.match(stderr, /^@wayuse\/build is not installed\nUsage: wayuse <command> /)
    })

    // Node.js itself looks for the package here, and finds none of that name.
    it("takes a misspelled command the same way", async () => {
        const {code, stderr} = await run(["slto", "list"])
        assert.equal(code, 95)
        assert.match(stderr, /^@wayuse\/slto is not installed\nUsage: wayuse <command> /)
    })

    it("says so when the package has no CLI()", async () => {
        const {code, stderr} = await run(["build"], {}, async () => ({}) as never)
        assert.equal(code, 95)
        assert.equal(stderr, "@wayuse/build has no CLI()\n")
    })

    // The package is there, so telling to install it would hide what is missing.
    it("leaves the failure of a package that cannot load a module of its own as it is", async () => {
        const failure = Object.assign(new Error("Cannot find package 'rollup' imported from /app/node_modules/@wayuse/build/dist/wayuse-build.js"), {code: "ERR_MODULE_NOT_FOUND"})
        const {code, stderr} = await run(["build"], {}, async () => {
            throw failure
        })
        assert.equal(code, 95)
        assert.ok(stderr.includes(String(failure.stack)), stderr)
    })

    it("takes no path for a command", async () => {
        for (const command of ["../build", "./build", "@wayuse/build", "Build", "build/x"]) {
            const {code, stderr} = await run([command])
            assert.equal(code, 95, command)
            assert.match(stderr, /^unknown command: /, command)
        }
    })
})
