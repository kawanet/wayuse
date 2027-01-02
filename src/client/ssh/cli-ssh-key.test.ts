import assert from "node:assert/strict"
import {mkdtemp, rm, writeFile} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {describe, it} from "node:test"
import {resolveConfig} from "../../build/config.ts"
import {createFakeServer} from "../../test-utils/fake-server.ts"
import {runCLI} from "../cli.ts"

const TITLE = "client/ssh/cli-ssh-key.test.ts"

// Made for this test alone.
const ED25519 = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFcEtQqrXlsR6in9o66hI9NPapd4UF2IPynP6vy317Ce"

describe(TITLE, () => {
    // The files of a test and the home of its server, in one directory.
    const withServer = async (test: (dir: string, run: (args: string[]) => Promise<{code: number, stdout: string, stderr: string, requests: number}>) => Promise<void>): Promise<void> => {
        const dir = await mkdtemp(join(tmpdir(), "wayuse-"))
        try {
            const server = createFakeServer({config: resolveConfig({terminal: {ssh: {}}}, "wayuse.config.ts"), homeDir: dir})
            await test(dir, async args => {
                const out: string[] = []
                const err: string[] = []
                const before = server.lines.length
                const code = await runCLI(args, {env: {WAYUSE_JWT: server.jwt}, stdout: {write: data => out.push(String(data))}, stderr: {write: data => err.push(String(data))}, fetch: server.fetch, cwd: dir})
                return {code, stdout: out.join(""), stderr: err.join(""), requests: server.lines.length - before}
            })
        } finally {
            await rm(dir, {recursive: true})
        }
    }

    it("prints the type, the fingerprint and the comment of the key it adds", () => withServer(async (dir, run) => {
        const file = join(dir, "id.pub")
        await writeFile(file, `${ED25519} demo key\n`)
        const added = await run(["ssh-key", "add", file])
        assert.equal(added.code, 0, added.stderr)
        assert.match(added.stdout, /^ssh-ed25519 SHA256:[A-Za-z0-9+/]{43} demo key\n$/)

        const again = await run(["ssh-key", "add", file])
        assert.notEqual(again.code, 0)
        assert.equal(again.stdout, "")
        assert.match(again.stderr, /^409 Already added: SHA256:/)
    }))

    it("reads a relative file from the cwd given", () => withServer(async (dir, run) => {
        await writeFile(join(dir, "id.pub"), `${ED25519} demo key\n`)
        const added = await run(["ssh-key", "add", "id.pub"])
        assert.equal(added.code, 0, added.stderr)
        assert.match(added.stdout, /^ssh-ed25519 SHA256:[A-Za-z0-9+/]{43} demo key\n$/)
    }))

    it("sends no file with a line that starts with a hyphen", () => withServer(async (dir, run) => {
        const file = join(dir, "id")
        await writeFile(file, "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAA\n-----END OPENSSH PRIVATE KEY-----\n")
        const result = await run(["ssh-key", "add", file])
        assert.notEqual(result.code, 0)
        assert.equal(result.requests, 0)
        assert.match(result.stderr, /^ssh-key add takes an OpenSSH public key file: /)
    }))

    it("sends a key whose comment has the words of a private key file", () => withServer(async (dir, run) => {
        const file = join(dir, "id.pub")
        await writeFile(file, `${ED25519} -----BEGIN PRIVATE KEY-----\n`)
        const result = await run(["ssh-key", "add", file])
        assert.equal(result.code, 0, result.stderr)
        assert.equal(result.requests, 1)
    }))

    it("takes add and one file", () => withServer(async (_dir, run) => {
        for (const args of [["ssh-key"], ["ssh-key", "list"], ["ssh-key", "add"], ["ssh-key", "add", "a", "b"]]) {
            const result = await run(args)
            assert.notEqual(result.code, 0, args.join(" "))
            assert.equal(result.requests, 0, args.join(" "))
            assert.match(result.stderr, /^(Usage: wayuse ssh-key |unknown command: ssh-key list|ssh-key add takes one public key file)/, args.join(" "))
        }
    }))
})
