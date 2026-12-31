import assert from "node:assert/strict"
import {describe, it} from "node:test"
import {runCLI} from "./cli.ts"

const TITLE = "client/cli-global.test.ts"

describe(TITLE, () => {
    // No server: each of these ends before a command would ask one.
    const run = async (args: string[]) => {
        const out: (string | Uint8Array)[] = []
        const err: string[] = []
        const code = await runCLI(args, {env: {}, stdout: {write: data => out.push(data)}, stderr: {write: data => err.push(String(data))}})
        return {code, stdout: out.join(""), stderr: err.join("")}
    }

    it("takes no option of a command before the command", async () => {
        const format = await run(["--format", "json", "jwt", "keygen"])
        assert.equal(format.code, 95)
        assert.equal(format.stdout, "")
        assert.match(format.stderr, /^Unknown option '--format'/)
        assert.match((await run(["--slot", "HEADLESS-2", "slot", "show"])).stderr, /^Unknown option '--slot'/)
        assert.match((await run(["-t", "exec", "ls"])).stderr, /^Unknown option '-t'/)
    })

    it("takes --env-file before the command alone", async () => {
        for (const args of [["status"], ["chrome", "list"], ["exec"], ["run"], ["ssh-key", "add", "key.pub"], ["ssh-proxy"]]) {
            const {code, stderr} = await run([args[0]!, "--env-file", ".env", ...args.slice(1)])
            assert.equal(code, 95, args[0])
            assert.match(stderr, /^Unknown option '--env-file'/, args[0])
        }
    })
})
