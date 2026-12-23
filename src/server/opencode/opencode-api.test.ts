import assert from "node:assert/strict"
import {mkdtemp, rm, writeFile} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {after, before, describe, it} from "node:test"
import {ApiError, createClient} from "../../api/api-client.ts"
import {resolveConfig} from "../../build/config.ts"
import {generateKeyPair, signJwt} from "../../jwt/jwt-sign.ts"
import {parsePublicKey} from "../../jwt/jwt-verify.ts"
import {type FakeOpencode, PASSWORD, createFakeOpencode} from "../../test-utils/fake-opencode.ts"
import {createApp} from "../app.ts"
import {OPENCODE_PASSWORD_FILE} from "../defaults.ts"

const TITLE = "server/opencode/opencode-api.test.ts"

describe(TITLE, () => {
    const pair = generateKeyPair()
    const jwt = signJwt({aud: "wayuse", sub: "alice"}, pair.privateKey)
    let opencode: FakeOpencode
    let runtimeDir: string

    before(async () => {
        opencode = await createFakeOpencode()
        runtimeDir = await mkdtemp(join(tmpdir(), "wayuse-"))
        await writeFile(join(runtimeDir, OPENCODE_PASSWORD_FILE), PASSWORD)
    })

    after(async () => {
        await opencode.close()
        await rm(runtimeDir, {recursive: true, force: true})
    })

    const clientOf = async (options: {token?: string, runtimeDir?: string, opencodeOrigin?: string, apps?: {opencode?: {}}} = {}) => {
        const config = resolveConfig({apps: options.apps ?? {opencode: {}}}, "wayuse.config.ts")
        const auth = {publicKey: parsePublicKey(pair.publicKey), audience: "wayuse"}
        const app = await createApp({config, stderr: {write: () => 0}, auth, runtimeDir, opencodeOrigin: opencode.origin, ...options})
        return createClient({url: "http://wayuse.test/", token: jwt, fetch: async (url, init) => app.request(url.href, init), ...options})
    }

    const refusal = (status: number, message: RegExp) => (error: unknown): boolean =>
        error instanceof ApiError && error.status === status && message.test(error.message)

    it("returns a code of opencode to whoever has a token, and nothing of the password", async () => {
        assert.deepEqual(await (await clientOf()).pairOpencode(), {code: "test-code", expires_in: 300})
    })

    it("keeps the code out of every cache", async () => {
        const res = await (await clientOf()).fetch("app/opencode/pair", {method: "POST"})
        assert.equal(res.headers.get("cache-control"), "no-store")
    })

    it("asks opencode for nothing without a token", async () => {
        const asked = opencode.requests.length
        await assert.rejects((await clientOf({token: ""})).pairOpencode(), refusal(401, /^invalid token$/))
        assert.equal(opencode.requests.length, asked)
    })

    it("answers 503 until opencode has started, and while it is down", async () => {
        const closed = "http://127.0.0.1:9"
        await assert.rejects((await clientOf({runtimeDir: join(runtimeDir, "missing")})).pairOpencode(), refusal(503, /^opencode has not started yet$/))
        await assert.rejects((await clientOf({opencodeOrigin: closed})).pairOpencode(), refusal(503, /^opencode is not running: /))
    })

    it("answers 503 when opencode refuses", async () => {
        const other = await mkdtemp(join(tmpdir(), "wayuse-"))
        try {
            await writeFile(join(other, OPENCODE_PASSWORD_FILE), "wrong")
            await assert.rejects((await clientOf({runtimeDir: other})).pairOpencode(), refusal(503, /^opencode returned 401$/))
        } finally {
            await rm(other, {recursive: true, force: true})
        }
    })

    it("has no route in an image without opencode", async () => {
        await assert.rejects((await clientOf({apps: {}})).pairOpencode(), refusal(404, /^Application not installed: opencode$/))
    })
})
