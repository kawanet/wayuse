import assert from "node:assert/strict"
import http from "node:http"
import net from "node:net"
import {after, before, beforeEach, describe, it} from "node:test"
import {type FakeChrome, createFakeChrome, waitFor} from "../../test-utils/fake-chrome.ts"
import {statusOf} from "../../test-utils/ws-client.ts"
import {createDevtoolsProxy} from "./devtools-proxy.ts"

const TITLE = "server/chrome/devtools-proxy-errors.test.ts"

describe(TITLE, () => {
    let chrome: FakeChrome

    before(async () => {
        chrome = await createFakeChrome()
    })

    beforeEach(() => chrome.reset())

    after(() => chrome.close())

    it("answers 503 when /json/version fails or Chrome refuses the upgrade", async () => {
        chrome.versionStatus = 500
        assert.equal(await statusOf(`http://${chrome.proxyOrigin}/app/chrome/devtools/browser`, undefined, chrome.bearer), 503)

        chrome.versionStatus = 200
        chrome.rejectUpgrade = true
        assert.equal(await statusOf(`http://${chrome.proxyOrigin}/app/chrome/devtools/browser`, undefined, chrome.bearer), 503)
    })

    it("answers 503 when Chrome is not listening", async () => {
        const closed = http.createServer()
        await new Promise<void>(resolve => closed.listen(0, "127.0.0.1", resolve))
        const deadPort = (closed.address() as net.AddressInfo).port
        await new Promise(resolve => closed.close(resolve))

        const dead = http.createServer().on("upgrade", createDevtoolsProxy({
            auth: chrome.auth,
            tickets: chrome.tickets,
            cdpOrigin: `http://127.0.0.1:${deadPort}`,
            log: () => 0,
        }))
        await new Promise<void>(resolve => dead.listen(0, "127.0.0.1", resolve))
        try {
            const {port} = dead.address() as net.AddressInfo
            assert.equal(await statusOf(`http://127.0.0.1:${port}/app/chrome/devtools/browser`, undefined, chrome.bearer), 503)
        } finally {
            dead.close()
        }
    })

    it("does not leave an upstream Chrome socket open if the client drops before upgrade", async () => {
        chrome.versionDelayMsec = 100
        const req = http.get(`http://${chrome.proxyOrigin}/app/chrome/devtools/browser`, {
            headers: {
                connection: "Upgrade",
                upgrade: "websocket",
                "sec-websocket-version": "13",
                "sec-websocket-key": Buffer.from("0123456789abcdef").toString("base64"),
                authorization: chrome.bearer,
            },
        })
        req.on("error", () => undefined)
        await new Promise(resolve => setTimeout(resolve, 20))
        req.destroy()
        await new Promise(resolve => setTimeout(resolve, 180))
        assert.equal(chrome.upstreamSockets.length, 0)
    })

    it("answers 400 to a handshake without a key, and opens no connection to Chrome", async () => {
        const status = await new Promise<number>((resolve, reject) => {
            http.get(`http://${chrome.proxyOrigin}/app/chrome/devtools/browser`, {
                headers: {
                    connection: "Upgrade",
                    upgrade: "websocket",
                    "sec-websocket-version": "13",
                    authorization: chrome.bearer,
                },
            }).on("response", res => {
                res.resume()
                resolve(res.statusCode ?? 0)
            }).on("error", reject)
        })
        assert.equal(status, 400)
        await waitFor(() => chrome.wss.clients.size === 0)
        assert.equal(chrome.wss.clients.size, 0)
    })

    it("answers 400 to a handshake of another version", async () => {
        const status = await new Promise<number>((resolve, reject) => {
            http.get(`http://${chrome.proxyOrigin}/app/chrome/devtools/browser`, {
                headers: {
                    connection: "Upgrade",
                    upgrade: "websocket",
                    "sec-websocket-version": "8",
                    "sec-websocket-key": Buffer.from("0123456789abcdef").toString("base64"),
                    authorization: chrome.bearer,
                },
            }).on("response", res => {
                res.resume()
                resolve(res.statusCode ?? 0)
            }).on("error", reject)
        })
        assert.equal(status, 400)
        assert.equal(chrome.upstreamRequests.length, 0)
    })
})
