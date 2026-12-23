import {serve} from "@hono/node-server"
import assert from "node:assert/strict"
import http from "node:http"
import type {AddressInfo} from "node:net"
import {after, before, describe, it} from "node:test"
import {resolveConfig} from "../../build/config.ts"
import {generateKeyPair} from "../../jwt/jwt-sign.ts"
import {parsePublicKey} from "../../jwt/jwt-verify.ts"
import {type FakeOpencode, GZIPPED, PASSWORD, createFakeOpencode} from "../../test-utils/fake-opencode.ts"
import {createApp} from "../app.ts"

const TITLE = "server/opencode/opencode-proxy.test.ts"

const waitFor = async (predicate: () => boolean, timeoutMsec = 2000) => {
    const until = Date.now() + timeoutMsec
    while (!predicate() && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 10))
}

// Behind a real server, as streams and headers of a connection show only there.
describe(TITLE, () => {
    const auth = {publicKey: parsePublicKey(generateKeyPair().publicKey), audience: "wayuse"}
    const basic = {authorization: `Basic ${btoa(`opencode:${PASSWORD}`)}`}
    let opencode: FakeOpencode
    let server: http.Server
    let origin: string

    const listen = async (opencodeOrigin: string, apps: {opencode?: {}} = {opencode: {}}) => {
        const app = await createApp({config: resolveConfig({apps}, "wayuse.config.ts"), stderr: {write: () => 0}, auth, runtimeDir: "/run/test", opencodeOrigin})
        return new Promise<http.Server>(resolve => {
            const server = serve({fetch: app.fetch, port: 0, hostname: "127.0.0.1"}, () => resolve(server as http.Server))
        })
    }

    const originOf = (server: http.Server) => `http://127.0.0.1:${(server.address() as AddressInfo).port}`

    const get = (path: string, headers: Record<string, string> = {}) => fetch(origin + path, {headers, redirect: "manual"})

    // Neither fetch() nor a URL sends a path as it is written, nor the header a browser adds.
    const raw = (path: string, headers: Record<string, string> = {}, base = origin) => new Promise<{res: http.IncomingMessage, body: Buffer}>((resolve, reject) => {
        http.get(base, {path, headers}, async res => {
            const chunks: Buffer[] = []
            for await (const chunk of res) chunks.push(chunk)
            resolve({res, body: Buffer.concat(chunks)})
        }).on("error", reject)
    })

    before(async () => {
        opencode = await createFakeOpencode()
        server = await listen(opencode.origin)
        origin = originOf(server)
    })

    after(async () => {
        server.closeAllConnections()
        await new Promise(resolve => server.close(resolve))
        await opencode.close()
    })

    it("passes a request on without its prefix, and asks for no token of wayuse", async () => {
        const res = await fetch(`${origin}/x/opencode/api/session?a=1&b=%2F?`, {method: "POST", headers: basic, body: "héllo"})
        assert.equal(res.status, 200)
        assert.deepEqual(await res.json(), {method: "POST", url: "/api/session?a=1&b=%2F?", body: "héllo"})
        assert.equal(opencode.requests.at(-1)!.headers.host, new URL(origin).host)
    })

    it("passes a request without a body on, whatever its method", async () => {
        for (const method of ["GET", "DELETE", "POST"]) {
            const res = await fetch(`${origin}/x/opencode/any`, {method})
            assert.deepEqual(await res.json(), {method, url: "/any", body: ""})
        }
    })

    it("returns a response as opencode has it, a compressed one among them", async () => {
        const {res, body} = await raw("/x/opencode/style.css")
        assert.equal(res.headers["content-encoding"], "gzip")
        assert.deepEqual(res.headers["set-cookie"], ["a=1", "b=2"])
        assert.deepEqual(body, GZIPPED)

        const cached = await get("/x/opencode/cached.js")
        assert.equal(cached.status, 304)
        assert.equal(cached.headers.get("etag"), `"1"`)
    })

    it("sends events on as they come, and leaves opencode when the browser does", async () => {
        const controller = new AbortController()
        const res = await fetch(`${origin}/x/opencode/api/event`, {signal: controller.signal})
        const reader = res.body!.getReader()
        const next = async () => new TextDecoder().decode((await reader.read()).value)
        assert.equal(await next(), "data: first\n\n")
        for (const stream of opencode.streams) stream.write("data: second\n\n")
        assert.equal(await next(), "data: second\n\n")

        assert.equal(opencode.streams.size, 1)
        controller.abort()
        await waitFor(() => !opencode.streams.size)
        assert.equal(opencode.streams.size, 0)
        assert.equal((await get("/ok")).status, 200)
    })

    it("ends the response when opencode goes away in the middle of it", async () => {
        const res = await fetch(`${origin}/x/opencode/api/event`)
        const reader = res.body!.getReader()
        await reader.read()
        for (const stream of opencode.streams) stream.destroy()
        await assert.rejects(reader.read())
        assert.equal((await get("/ok")).status, 200)
    })

    it("adds the slash that the addresses of the UI are relative to", async () => {
        const res = await get("/x/opencode?session=1")
        assert.equal(res.status, 302)
        assert.equal(new URL(res.headers.get("location")!, `${origin}/prefix/x/opencode`).href, `${origin}/prefix/x/opencode/?session=1`)
    })

    it("leads a page that opencode has just refused to the console, once", async () => {
        const refused = await get("/x/opencode/api/session")
        assert.equal(refused.status, 401)
        // Not the challenge of opencode, which its UI would answer with a form for the password.
        assert.equal(refused.headers.get("www-authenticate"), "Bearer")
        const cookie = refused.headers.get("set-cookie")!.split(";")[0]!

        const {res} = await raw("/x/opencode/?session=1", {cookie, "sec-fetch-mode": "navigate"})
        assert.equal(res.statusCode, 302)
        assert.equal(new URL(res.headers.location!, `${origin}/prefix/x/opencode/`).href, `${origin}/prefix/console/opencode/?session=1`)
        assert.match(res.headers["set-cookie"]![0]!, /^\w+=; Max-Age=0; /)

        // Over plain HTTP a browser says nothing of how it asks.
        assert.equal((await raw("/x/opencode/", {cookie})).res.statusCode, 302)
        assert.equal((await raw("/x/opencode/", {"sec-fetch-mode": "navigate"})).res.statusCode, 200)
    })

    // A reverse proxy may put several servers on one origin, and a browser sends the cookie to all of them.
    it("takes no notice of the cookie of another server", async () => {
        const cookie = (await get("/x/opencode/api/session")).headers.get("set-cookie")!.split(";")[0]!
        const other = await listen(opencode.origin)
        try {
            assert.equal((await raw("/x/opencode/", {cookie}, originOf(other))).res.statusCode, 200)
        } finally {
            other.closeAllConnections()
            await new Promise(resolve => other.close(resolve))
        }
        assert.equal((await raw("/x/opencode/", {cookie})).res.statusCode, 302)
    })

    it("leads nothing but a page there", async () => {
        const cookie = (await get("/x/opencode/api/session")).headers.get("set-cookie")!.split(";")[0]!
        assert.equal((await raw("/x/opencode/", {cookie, "sec-fetch-mode": "same-origin"})).res.statusCode, 200)
        assert.equal((await raw("/x/opencode/app.js", {cookie, "sec-fetch-mode": "navigate"})).res.statusCode, 200)
    })

    it("leaves a 401 outside the API as it is", async () => {
        const res = await get("/x/opencode/private")
        assert.equal(res.status, 401)
        assert.equal(await res.text(), "private")
        assert.equal(res.headers.get("set-cookie"), null)
    })

    it("relays nothing outside its prefix", async () => {
        const asked = opencode.requests.length
        for (const path of ["/x/", "/x/other/", "/x/opencodes/", "/wayuse/config"]) assert.equal((await get(path)).status, 401, path)
        assert.equal((await raw("/x/%6fpencode/api/session")).res.statusCode, 404)
        assert.equal(opencode.requests.length, asked)
    })

    it("answers 503 while opencode is down", async () => {
        const other = await listen("http://127.0.0.1:9")
        try {
            const res = await fetch(`${originOf(other)}/x/opencode/`)
            assert.equal(res.status, 503)
            assert.match((await res.json() as {error: {message: string}}).error.message, /^opencode is not running: /)
        } finally {
            other.close()
        }
    })

    it("has no route in an image without opencode", async () => {
        const other = await listen(opencode.origin, {})
        try {
            assert.equal((await fetch(`${originOf(other)}/x/opencode/`)).status, 401)
        } finally {
            other.close()
        }
    })
})
