import assert from "node:assert/strict"
import {mkdir, mkdtemp, readFile, rm, stat} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {describe, it} from "node:test"
import {parseEnv} from "node:util"
import {publicKeyOf} from "../jwt/jwt-sign.ts"
import {createRun} from "../test-utils/cli-run.ts"
import {createFakeServer} from "../test-utils/fake-server.ts"
import type {Env} from "./cli-io.ts"

const TITLE = "client/cli-jwt.test.ts"

describe(TITLE, () => {
    const server = createFakeServer()

    const run = createRun(server)

    it("never prints a key or creates directories for an invalid output path", async () => {
        const dir = await mkdtemp(join(tmpdir(), "wayuse-"))
        try {
            const missing = join(dir, "missing")
            for (const file of ["", join(missing, "sign.env")]) {
                const result = await run(["jwt", "keygen", "-o", file], {})
                assert.notEqual(result.code, 0)
                assert.equal(result.stdout, "")
            }
            await assert.rejects(stat(missing), {code: "ENOENT"})
        } finally {
            await rm(dir, {recursive: true})
        }
    })

    it("writes a key pair, the public key and a token to separate new profiles", async () => {
        const config = await mkdtemp(join(tmpdir(), "wayuse-"))
        try {
            const dir = join(config, "wayuse")
            await mkdir(dir)
            const env = {XDG_CONFIG_HOME: config}
            const sign = ["--profile", "sign", "jwt"]
            const save = async (args: string[], name: string, mode: number) => {
                const path = join(dir, name)
                const first = await run([...args, "--output", path], env)
                assert.equal(first.code, 0, first.stderr)
                assert.equal(first.stdout, "")
                const data = await readFile(path, "utf8")
                if (process.platform !== "win32") assert.equal((await stat(path)).mode & 0o777, mode & ~process.umask())
                const again = await run([...args, "-o", path], env)
                assert.notEqual(again.code, 0)
                assert.match(again.stderr, /EEXIST/)
                assert.equal(again.stdout, "")
                assert.equal(await readFile(path, "utf8"), data)
                return parseEnv(data)
            }
            const pair = await save(["jwt", "keygen"], "sign.env", 0o600)
            const pub = await save([...sign, "public-key"], "server.env", 0o644)
            assert.deepEqual(pub, {WAYUSE_JWT_PUBLIC_KEY: publicKeyOf(pair.WAYUSE_JWT_PRIVATE_KEY!)})
            assert.equal(pair.WAYUSE_JWT_PUBLIC_KEY, pub.WAYUSE_JWT_PUBLIC_KEY)
            const token = await save([...sign, "sign", "--sub", "alice", "--format", "env"], "default.env", 0o600)
            assert.match(token.WAYUSE_JWT!, /^[^.]+\.[^.]+\.[^.]+$/)
        } finally {
            await rm(config, {recursive: true})
        }
    })

    it("writes a relative output file in the cwd given", async () => {
        const dir = await mkdtemp(join(tmpdir(), "wayuse-"))
        try {
            const result = await createRun(server, {cwd: dir})(["jwt", "keygen", "-o", "sign.env"], {})
            assert.equal(result.code, 0, result.stderr)
            assert.match(await readFile(join(dir, "sign.env"), "utf8"), /^WAYUSE_JWT_PRIVATE_KEY=/m)
        } finally {
            await rm(dir, {recursive: true})
        }
    })

    it("keeps the requested format for files and accepts - for stdout", async () => {
        const dir = await mkdtemp(join(tmpdir(), "wayuse-"))
        try {
            const env = parseEnv((await run(["jwt", "keygen", "-o", "-"], {})).stdout)
            const args = ["jwt", "public-key", "--format", "json"]
            const file = join(dir, "key.env")
            assert.equal((await run([...args, "-o", file], env)).code, 0)
            assert.equal(await readFile(file, "utf8"), (await run([...args, "-o", "-"], env)).stdout)
            assert.equal(JSON.parse(await readFile(file, "utf8")), env.WAYUSE_JWT_PUBLIC_KEY)
        } finally {
            await rm(dir, {recursive: true})
        }
    })

    it("makes a key pair and signs a token without reaching the server", async () => {
        const env: Env = Object.fromEntries((await run(["jwt", "keygen"], {})).stdout.trim().split("\n").map(line => line.split(/=(.*)/s).slice(0, 2)))
        assert.deepEqual(Object.keys(env), ["WAYUSE_JWT_PRIVATE_KEY", "WAYUSE_JWT_PUBLIC_KEY"])
        assert.equal(publicKeyOf(env.WAYUSE_JWT_PRIVATE_KEY!), env.WAYUSE_JWT_PUBLIC_KEY)
        assert.equal((await run(["jwt", "public-key"], env)).stdout, `WAYUSE_JWT_PUBLIC_KEY=${env.WAYUSE_JWT_PUBLIC_KEY}\n`)

        const jwt = (await run(["jwt", "sign", "--sub", "alice", "--claim", "admin", "--claim", "team=dev", "--claim", "aud=other"], env)).stdout.trim()
        const {iat, ...claims} = JSON.parse(Buffer.from(jwt.split(".")[1]!, "base64url").toString())
        assert.equal(typeof iat, "number")
        assert.deepEqual(claims, {admin: true, team: "dev", aud: "wayuse", sub: "alice"})
    })

    it("signs for the audience --aud names", async () => {
        const env: Env = Object.fromEntries((await run(["jwt", "keygen"], {})).stdout.trim().split("\n").map(line => line.split(/=(.*)/s).slice(0, 2)))
        const jwt = (await run(["jwt", "sign", "--sub", "alice", "--aud", "other"], env)).stdout.trim()
        assert.equal(JSON.parse(Buffer.from(jwt.split(".")[1]!, "base64url").toString()).aud, "other")

        const empty = await run(["jwt", "sign", "--sub", "alice", "--aud", ""], env)
        assert.equal(empty.code, 95)
        assert.match(empty.stderr, /^--aud must not be empty\n/)
    })
})
