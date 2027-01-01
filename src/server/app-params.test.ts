// A route that forgets to check its parameters would ignore them again, so every route there is gets one it does not take.

import assert from "node:assert/strict"
import {describe, it} from "node:test"
import {resolveConfig} from "../build/config.ts"
import {generateKeyPair, signJwt} from "../jwt/jwt-sign.ts"
import {parsePublicKey} from "../jwt/jwt-verify.ts"
import {createApp} from "./app.ts"

const TITLE = "server/app-params.test.ts"

describe(TITLE, () => {
    const config = resolveConfig({apps: {chrome: {}, opencode: {}, vscode: {}}, terminal: {ssh: {}}}, "wayuse.config.ts")
    const pair = generateKeyPair()
    const headers = {authorization: `Bearer ${signJwt({aud: "wayuse", sub: "user@example.test", iat: 1}, pair.privateKey)}`}

    const app = createApp({
        config, stderr: {write: () => true}, auth: {publicKey: parsePublicKey(pair.publicKey), audience: "wayuse"}, runtimeDir: "/run/test", exec: async () => {
            throw new Error("no command is expected to run")
        },
    })

    // The routes behind the token, each with a screen or a tab that its path could name.
    const routes = async () => (await app).routes
        .filter(({method, path}) => method !== "ALL" && path !== "/" && path !== "/ok")
        .map(({method, path}) => ({
            method,
            url: path.replace(":id", path.startsWith("/slot/") ? "HEADLESS-1" : "0".repeat(32)).replace(":name", "sid"),
        }))

    const refused = async (url: string, init: RequestInit) => {
        const res = await (await app).request(url, {...init, headers})
        assert.deepEqual([res.status, await res.json()], [400, {error: {message: "Unknown parameter: zz"}}], `${init.method} ${url}`)
    }

    it("refuses an unknown name in the query of every route", async () => {
        const all = await routes()
        assert.ok(all.some(({url}) => url === "/auth/me"))
        for (const {method, url} of all) await refused(`${url}?zz=1`, {method})
    })

    it("refuses an unknown name in the body of every POST and PUT", async () => {
        const all = (await routes()).filter(({method}) => method === "POST" || method === "PUT")
        assert.ok(all.some(({url}) => url === "/clipboard"))
        for (const {method, url} of all) await refused(url, {method, body: `{"zz": 1}`})
    })

    it("takes \"_\" in a query and in a body", async () => {
        const server = await app
        assert.equal((await server.request("/auth/me?_=123", {headers})).status, 200)
        assert.equal((await server.request("/auth/ticket?_=123", {method: "POST", body: `{"_": 1}`, headers})).status, 200)
    })
})
