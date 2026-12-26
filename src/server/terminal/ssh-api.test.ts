import assert from "node:assert/strict"
import {mkdir, mkdtemp, readFile, rm, stat, writeFile} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {describe, it} from "node:test"
import {ApiError, createClient} from "../../api/api-client.ts"
import {resolveConfig} from "../../build/config.ts"
import {createFakeServer} from "../../test-utils/fake-server.ts"

const TITLE = "server/terminal/ssh-api.test.ts"

// Made for this test alone. The fingerprints are those ssh-keygen -l prints.
const ED25519 = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFcEtQqrXlsR6in9o66hI9NPapd4UF2IPynP6vy317Ce"
const ED25519_FINGERPRINT = "SHA256:LMDkqm4Tuq46jeD/hpJR4aadCQxwEgAf6eq2kB9bfkc"
const ECDSA = "ecdsa-sha2-nistp256 AAAAE2VjZHNhLXNoYTItbmlzdHAyNTYAAAAIbmlzdHAyNTYAAABBBIp/XSEuRXRUL/cANp45jtHY4wtBQ6VnKb7yTmP/lhYCmc0BA5AaxpWiE1ZSWbgmz7NmZouIcN7PaZxCzeEniCk="
const ECDSA_FINGERPRINT = "SHA256:LY7s3gx9neEDRl3GhCEND/seKbEpHCuiiDtdDrtf6ak"

describe(TITLE, () => {
    // A home of its own for each test, which the server takes for that of its user.
    const withHome = async (run: (homeDir: string) => Promise<void>): Promise<void> => {
        const homeDir = await mkdtemp(join(tmpdir(), "wayuse-"))
        try {
            await run(homeDir)
        } finally {
            await rm(homeDir, {recursive: true})
        }
    }

    const sshServer = (homeDir: string) => {
        const server = createFakeServer({config: resolveConfig({terminal: {ssh: {}}}, "wayuse.config.ts"), homeDir})
        const client = createClient({url: "http://wayuse.test/", token: server.jwt, fetch: server.fetch})
        const post = (body: string, token: string | undefined = server.jwt) => server.fetch(new URL("http://wayuse.test/ssh/authorized_keys"), {method: "POST", headers: {...(token && {authorization: `Bearer ${token}`}), "content-type": "application/json"}, body})
        return {client, post}
    }

    it("adds a key to a new authorized_keys that OpenSSH would read", () => withHome(async homeDir => {
        const {client} = sshServer(homeDir)
        assert.deepEqual(await client.addSshKey(`# mine\n\n${ED25519} demo key\n`), {keytype: "ssh-ed25519", fingerprint: ED25519_FINGERPRINT, comment: "demo key"})
        assert.deepEqual(await client.addSshKey(ECDSA), {keytype: "ecdsa-sha2-nistp256", fingerprint: ECDSA_FINGERPRINT, comment: ""})

        const file = join(homeDir, ".ssh", "authorized_keys")
        assert.equal(await readFile(file, "utf8"), `${ED25519} demo key\n${ECDSA}\n`)
        assert.equal((await stat(file)).mode & 0o077, 0)
        assert.equal((await stat(join(homeDir, ".ssh"))).mode & 0o077, 0)
    }))

    it("answers 201 for a key it adds and 409 for one that is there", () => withHome(async homeDir => {
        const {client, post} = sshServer(homeDir)
        const dir = join(homeDir, ".ssh")
        await mkdir(dir)
        const before = `command="true" ${ED25519} theirs`
        await writeFile(join(dir, "authorized_keys"), before)

        await assert.rejects(client.addSshKey(`${ED25519} mine`), (error: unknown) => error instanceof ApiError && error.status === 409 && error.message === `Already added: ${ED25519_FINGERPRINT}`)
        assert.equal(await readFile(join(dir, "authorized_keys"), "utf8"), before)

        assert.equal((await post(JSON.stringify({key: `${ECDSA} second`}))).status, 201)
        assert.equal(await readFile(join(dir, "authorized_keys"), "utf8"), `${before}\n${ECDSA} second\n`)
    }))

    it("adds a key once when two requests bring it at the same time", () => withHome(async homeDir => {
        const {post} = sshServer(homeDir)
        const body = JSON.stringify({key: `${ED25519} twice`})
        const statuses = (await Promise.all([post(body), post(body)])).map(res => res.status).sort()
        assert.deepEqual(statuses, [201, 409])
        assert.equal(await readFile(join(homeDir, ".ssh", "authorized_keys"), "utf8"), `${ED25519} twice\n`)
    }))

    it("adds nothing to a file it cannot read", () => withHome(async homeDir => {
        const {post} = sshServer(homeDir)
        const file = join(homeDir, ".ssh", "authorized_keys")
        await mkdir(file, {recursive: true})
        const res = await post(JSON.stringify({key: ED25519}))
        assert.equal(res.status, 409)
        assert.deepEqual(await res.json(), {error: {message: "Cannot read authorized_keys: EISDIR"}})
        assert.equal((await stat(file)).isDirectory(), true)
    }))

    it("refuses what is not one public key without options", () => withHome(async homeDir => {
        const {post} = sshServer(homeDir)
        const bodies = [
            ["", "Invalid key: undefined"],
            [`{"key": 1}`, "Invalid key: 1"],
            [JSON.stringify({key: "# nothing\n"}), "Expected one public key, found 0"],
            [JSON.stringify({key: `${ED25519}\n${ECDSA}\n`}), "Expected one public key, found 2"],
            [JSON.stringify({key: "-----BEGIN OPENSSH PRIVATE KEY-----"}), "Not an OpenSSH public key"],
            [JSON.stringify({key: `${ED25519.slice(0, -1)} cut`}), "Not an OpenSSH public key"],
            [JSON.stringify({key: `${ED25519.slice(0, -4)} cut`}), "Not an OpenSSH public key"],
            [JSON.stringify({key: `${ED25519} a\u001b[2Jb`}), "Not an OpenSSH public key"],
            [JSON.stringify({key: `command="true" ${ED25519}`}), "Options before the key type are not accepted"],
        ]
        for (const [body, message] of bodies) {
            const res = await post(body!)
            assert.equal(res.status, 400, body)
            assert.deepEqual(await res.json(), {error: {message}})
        }
        await assert.rejects(stat(join(homeDir, ".ssh")), {code: "ENOENT"})
    }))

    it("needs a token, and has no route in an image without SSH", () => withHome(async homeDir => {
        const body = JSON.stringify({key: ED25519})
        const init = {method: "POST", headers: {"content-type": "application/json"}, body}
        const url = new URL("http://wayuse.test/ssh/authorized_keys")

        assert.equal((await sshServer(homeDir).post(body, "")).status, 401)

        const open = createFakeServer({config: resolveConfig({auth: false, terminal: {ssh: {}}}, "wayuse.config.ts"), homeDir})
        const refused = await open.fetch(url, init)
        assert.equal(refused.status, 404)
        assert.deepEqual(await refused.json(), {error: {message: "Not available with auth: false"}})

        const without = createFakeServer({homeDir})
        assert.equal((await without.fetch(url, {...init, headers: {...init.headers, authorization: `Bearer ${without.jwt}`}})).status, 404)
        await assert.rejects(stat(join(homeDir, ".ssh")), {code: "ENOENT"})
    }))
})
