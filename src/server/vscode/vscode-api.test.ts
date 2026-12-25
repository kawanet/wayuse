import assert from "node:assert/strict"
import {mkdtemp, rm, writeFile} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {after, before, describe, it} from "node:test"
import {ApiError, createClient} from "../../api/api-client.ts"
import {resolveConfig} from "../../build/config.ts"
import {generateKeyPair, signJwt} from "../../jwt/jwt-sign.ts"
import {parsePublicKey} from "../../jwt/jwt-verify.ts"
import {createApp} from "../app.ts"
import {VSCODE_TOKEN_FILE} from "../defaults.ts"

const TITLE = "server/vscode/vscode-api.test.ts"

describe(TITLE, () => {
    const pair = generateKeyPair()
    const jwt = signJwt({aud: "wayuse", sub: "alice"}, pair.privateKey)
    let runtimeDir: string

    before(async () => {
        runtimeDir = await mkdtemp(join(tmpdir(), "wayuse-"))
        await writeFile(join(runtimeDir, VSCODE_TOKEN_FILE), "test-token\n")
    })

    after(async () => {
        await rm(runtimeDir, {recursive: true, force: true})
    })

    const clientOf = async (options: {token?: string, runtimeDir?: string, apps?: {vscode?: {}}} = {}) => {
        const config = resolveConfig({apps: options.apps ?? {vscode: {}}}, "wayuse.config.ts")
        const auth = {publicKey: parsePublicKey(pair.publicKey), audience: "wayuse"}
        const app = await createApp({config, stderr: {write: () => 0}, auth, runtimeDir, ...options})
        return createClient({url: "http://wayuse.test/", token: jwt, fetch: async (url, init) => app.request(url.href, init), ...options})
    }

    const refusal = (status: number, message: RegExp) => (error: unknown): boolean =>
        error instanceof ApiError && error.status === status && message.test(error.message)

    it("returns the token of VS Code to whoever has a token of wayuse", async () => {
        assert.deepEqual(await (await clientOf()).getVscodeToken(), {token: "test-token"})
    })

    it("keeps the token out of every cache", async () => {
        const res = await (await clientOf()).fetch("app/vscode/token")
        assert.equal(res.headers.get("cache-control"), "no-store")
    })

    it("returns nothing without a token of wayuse", async () => {
        await assert.rejects((await clientOf({token: ""})).getVscodeToken(), refusal(401, /^invalid token$/))
    })

    it("answers 503 until VS Code has started", async () => {
        await assert.rejects((await clientOf({runtimeDir: join(runtimeDir, "missing")})).getVscodeToken(), refusal(503, /^VS Code has not started yet$/))
    })

    it("answers 503 while the file of the token is empty", async () => {
        const empty = await mkdtemp(join(tmpdir(), "wayuse-"))
        await writeFile(join(empty, VSCODE_TOKEN_FILE), "")
        await assert.rejects((await clientOf({runtimeDir: empty})).getVscodeToken(), refusal(503, /^VS Code has not started yet$/))
        await rm(empty, {recursive: true, force: true})
    })

    it("has no route in an image without VS Code", async () => {
        await assert.rejects((await clientOf({apps: {}})).getVscodeToken(), refusal(404, /^Application not installed: vscode$/))
    })
})
