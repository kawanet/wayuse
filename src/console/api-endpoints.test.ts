import assert from "node:assert/strict"
import {once} from "node:events"
import {readFileSync} from "node:fs"
import type {AddressInfo} from "node:net"
import {Readable} from "node:stream"
import {describe, it} from "node:test"
import {WebSocketServer} from "ws"
import {resolveConfig} from "../build/config.ts"
import {runCLI} from "../client/cli.ts"
import {requestOf as inspectOf} from "../server/chrome/inspect-handler.ts"
import {createFakeServer} from "../test-utils/fake-server.ts"
import {type Values, CLICKABLE, ENDPOINTS, INPUTS, SELECTS, cliOf, endpointGroupsOf, endpointOfHash, endpointsFor, fieldsOf, hashOf, keyOf, optionsOf, requestOf} from "./api-endpoints.ts"

const TITLE = "console/api-endpoints.test.ts"

const find = (key: string) => ENDPOINTS.find(endpoint => keyOf(endpoint) === key)!

// Splits a command as a POSIX shell would, for the words cliOf() writes: bare, or in single quotes.
const shellSplit = (command: string): string[] =>
    [...command.matchAll(/(?:'((?:[^']|'\\'')*)'|(\S+))/g)].map(([, quoted, bare]) => (quoted != null ? quoted.replaceAll(`'\\''`, "'") : bare!))

const VALUES: Values = {
    slot: "HEADLESS-2", id: "0123456789ABCDEF0123456789ABCDEF", url: "https://example.test/?a=1&b=2", width: "1024", height: "768", context: "temporary", replace: "true", "tab-name": "@phone", device: "phone",
    cookie: "sid", selector: "main > a#button", x: "100", y: "200", button: "ctrl+button1", keys: "ctrl+l .. Return", text: "it's a text", key: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI0example user@example.test", expression: "document.title",
    "url-pattern": " */api/*  */login ", header: "set-cookie", query: "*", req: "", res: "application/json text/*", "max-count": "2", "max-time": "5000",
}

const INSPECT = {tab: VALUES.id, url: ["*/api/*", "*/login"], header: ["set-cookie"], query: ["*"], res: ["application/json", "text/*"], maxCount: 2, maxTime: 5000}

describe(TITLE, () => {
    it("sends no parameter that the server refuses, with every field filled", async () => {
        const config = resolveConfig({apps: {chrome: {}, opencode: {}, vscode: {}}, terminal: {ssh: {}}}, "wayuse.config.ts")
        const {fetch, jwt} = createFakeServer({config})
        for (const endpoint of ENDPOINTS) {
            const {method, path, body} = requestOf(endpoint, VALUES)
            if (method === "WS") {
                inspectOf(JSON.stringify(body), {idOf: (id: string) => id} as Parameters<typeof inspectOf>[1])
                continue
            }
            const res = await fetch(new URL(path, "http://wayuse.test/"), {method, headers: {authorization: `Bearer ${jwt}`}, body: body && JSON.stringify(body)})
            assert.doesNotMatch(await res.text(), /(Unknown|Missing) parameter/, `${method} ${path}`)
        }
    })

    it("puts the values into the path, and into the body as numbers where they are", () => {
        assert.deepEqual(requestOf(find("GET slot/:slot/capture.png"), VALUES), {method: "GET", path: "slot/HEADLESS-2/capture.png"})
        assert.deepEqual(requestOf(find("POST slot/:slot/click"), VALUES), {method: "POST", path: "slot/HEADLESS-2/click", body: {x: 100, y: 200, button: "ctrl+button1"}})
        assert.deepEqual(requestOf(find("POST slot/:slot/resize"), VALUES), {method: "POST", path: "slot/HEADLESS-2/resize", body: {width: 1024, height: 768}})
        assert.deepEqual(requestOf(find("POST ssh/authorized_keys"), VALUES), {method: "POST", path: "ssh/authorized_keys", body: {key: VALUES.key}})
        assert.deepEqual(requestOf(find("POST app/chrome/tab/"), VALUES).body, {url: VALUES.url, replace: true, tab: "@phone", device: "phone", width: 1024, height: 768, slot: "HEADLESS-2", context: "temporary"})
    })

    it("puts a selector into the query, and leaves an empty one out", () => {
        const capture = find("GET app/chrome/tab/:id/capture.jpg")
        assert.equal(requestOf(capture, {id: "@phone", selector: "#button"}).path, "app/chrome/tab/%40phone/capture.jpg?selector=%23button")
        assert.equal(cliOf(capture, {id: "@phone", selector: "#button"}), "npx wayuse chrome capture --selector '#button' --tab @phone -o capture.jpg")
        assert.equal(requestOf(capture, {id: "@phone", selector: ""}).path, "app/chrome/tab/%40phone/capture.jpg")
        assert.equal(cliOf(capture, {id: "@phone", selector: ""}), "npx wayuse chrome capture --tab @phone -o capture.jpg")
    })

    it("clicks a selector or a point, and leaves it to the server to refuse both", () => {
        const click = find("POST app/chrome/tab/:id/click")
        const point = {id: "@phone", selector: "", x: "0", y: "20"}
        const selector = {id: "@phone", selector: "#button", x: "", y: ""}
        assert.deepEqual(requestOf(click, point).body, {x: 0, y: 20})
        assert.equal(cliOf(click, point), "npx wayuse chrome click 0 20 --tab @phone")
        assert.deepEqual(requestOf(click, selector).body, {selector: "#button"})
        assert.equal(cliOf(click, selector), "npx wayuse chrome click --selector '#button' --tab @phone")
        assert.deepEqual(requestOf(click, {...point, selector: "#button"}).body, {selector: "#button", x: 0, y: 20})
        assert.equal(cliOf(click, {...point, selector: "#button"}), "npx wayuse chrome click 0 20 --selector '#button' --tab @phone")
    })

    it("leaves an empty value out of the body, for the server to fill in", () => {
        assert.deepEqual(requestOf(find("POST app/chrome/tab/"), {url: "about:blank", slot: "", width: "", height: "", context: ""}).body, {url: "about:blank"})
    })

    it("writes the wayuse command, with quotes where a shell needs them", () => {
        assert.equal(cliOf(find("GET slot/"), VALUES), "npx wayuse slot list")
        assert.equal(cliOf(find("POST slot/:slot/key"), VALUES), "npx wayuse slot key 'ctrl+l .. Return' --slot HEADLESS-2")
        assert.equal(cliOf(find("POST slot/:slot/resize"), VALUES), "npx wayuse slot resize 1024x768 --slot HEADLESS-2")
        assert.equal(cliOf(find("POST slot/:slot/resize"), {slot: "HEADLESS-2", width: "1024", height: ""}), "npx wayuse slot resize --slot HEADLESS-2")
        assert.equal(cliOf(find("PUT clipboard"), VALUES), `printf %s 'it'\\''s a text' | npx wayuse clipboard set`)
        assert.equal(cliOf(find("POST app/chrome/tab/"), VALUES), "npx wayuse chrome open 'https://example.test/?a=1&b=2' --detach --replace --tab @phone --device phone --size 1024x768 --slot HEADLESS-2 --context temporary")
        assert.equal(cliOf(find("POST ssh/authorized_keys"), VALUES), undefined)
        assert.equal(cliOf(find("GET ok"), VALUES), undefined)
    })

    it("takes patterns separated by spaces, each with an option of its own", () => {
        const inspect = find("WS app/chrome/inspect")
        assert.deepEqual(requestOf(inspect, VALUES), {method: "WS", path: "app/chrome/inspect", body: INSPECT})
        assert.equal(cliOf(inspect, VALUES), `npx wayuse chrome inspect --tab ${VALUES.id} --url '*/api/*' --url '*/login' --header set-cookie --query '*' --res application/json --res 'text/*' --max-count 2 --max-time 5000`)
        assert.deepEqual(requestOf(inspect, {id: VALUES.id, "url-pattern": " ", "max-time": ""}).body, {tab: VALUES.id})
        assert.equal(cliOf(inspect, {id: VALUES.id, "url-pattern": " ", "max-time": ""}), `npx wayuse chrome inspect --tab ${VALUES.id}`)
    })

    it("drops an option whose value is empty, and keeps an empty argument", () => {
        assert.equal(cliOf(find("POST app/chrome/tab/"), {url: "about:blank", width: "1024"}), "npx wayuse chrome open about:blank --detach")
        assert.equal(cliOf(find("PUT clipboard"), {text: ""}), "printf %s '' | npx wayuse clipboard set")
    })

    it("names each endpoint in a hash that a browser leaves as it is", () => {
        assert.equal(hashOf(find("POST app/chrome/tab/")), "#!?method=POST&endpoint=/app/chrome/tab/")
        for (const endpoint of ENDPOINTS) {
            const {hash} = new URL(hashOf(endpoint), "http://127.0.0.1:9580/console/api/")
            assert.equal(hash, hashOf(endpoint))
            assert.equal(endpointOfHash(ENDPOINTS, hash), endpoint)
        }
    })

    it("takes the first endpoint of the path without a method, and none it does not have", () => {
        assert.equal(endpointOfHash(ENDPOINTS, "#!?endpoint=/app/chrome/tab/"), find("GET app/chrome/tab/"))
        assert.equal(endpointOfHash(ENDPOINTS, "#!?endpoint=%2Fslot%2F%3Aslot%2Fkey"), find("POST slot/:slot/key"))
        for (const hash of ["", "#!?endpoint=", "#!?method=GET", "#!?endpoint=/nosuch", "#!?method=PUT&endpoint=/slot/", "#endpoint=/slot/"]) {
            assert.equal(endpointOfHash(ENDPOINTS, hash), undefined, hash)
        }
        const withoutChrome = endpointsFor(resolveConfig({}, "wayuse.config.ts"))
        assert.equal(endpointOfHash(withoutChrome, "#!?endpoint=/app/chrome/tab/"), undefined)
    })

    it("lists each endpoint once, and takes only fields the form has", () => {
        assert.equal(new Set(ENDPOINTS.map(keyOf)).size, ENDPOINTS.length)
        const html = readFileSync(new URL("../../packages/build/rootfs/opt/wayuse/htdocs/console/api/index.html", import.meta.url), "utf8")
        for (const endpoint of ENDPOINTS) {
            for (const field of fieldsOf(endpoint)) {
                assert.ok(field in VALUES, `${keyOf(endpoint)}: ${field}`)
                assert.ok([...SELECTS, ...INPUTS].includes(field), `the form reads no ${field}`)
                assert.ok(html.includes(`data-field="${field}"`), `index.html missing data-field="${field}"`)
            }
        }
    })

    it("filters endpoints by the image configuration", () => {
        const keys = (input: Parameters<typeof resolveConfig>[0]) => endpointsFor(resolveConfig(input, "wayuse.config.ts")).map(keyOf)
        assert.ok(!keys({}).includes("POST ssh/authorized_keys"))
        assert.ok(keys({}).includes("POST auth/ticket"))
        assert.ok(keys({terminal: {ssh: {}}}).includes("POST ssh/authorized_keys"))
        assert.ok(keys({apps: {chrome: {}}}).includes("WS app/chrome/inspect"))
        assert.ok(keys({}).includes("GET slot/"))
        assert.deepEqual(keys({screen: {outputs: 0}}).filter(key => /slot|clipboard/.test(key)), [])
    })

    // Only the paths tie a capture to its click, so a renamed endpoint would leave a click on the picture doing nothing.
    it("sends a click on each clickable capture to an endpoint that takes it", () => {
        for (const [path, {field, click}] of Object.entries(CLICKABLE)) {
            const capture = ENDPOINTS.find(endpoint => endpoint.path === path)
            assert.equal(capture?.method, "GET", path)
            assert.equal(capture?.shows, "image", path)
            assert.ok(fieldsOf(capture!).includes(field), path)

            const target = ENDPOINTS.find(endpoint => keyOf(endpoint) === click)
            assert.ok(target, click)
            assert.ok(fieldsOf(target).includes(field), click)
            assert.ok(fieldsOf(target).includes("x"), click)
            assert.ok(fieldsOf(target).includes("y"), click)
        }
    })

    // A tab's title comes from whatever page is open, and must stay words in the pull-down.
    it("writes the choices of a pull-down with their words escaped", () => {
        const [first, second] = optionsOf([["1", "plain"], ["2", `<b> & "quoted"`]]).map(node => node.outerHTML)
        assert.equal(first, `<option value="1">plain</option>`)
        assert.ok(second!.startsWith(`<option value="2">`), second)
        assert.ok(!second!.includes("<b>"), second)
        assert.ok(second!.includes("&lt;b&gt; &amp; "), second)
    })

    it("groups the endpoints by the first part of the path, each under its place in the list", () => {
        const endpoints = [find("GET slot/"), find("GET clipboard"), find("POST slot/:slot/click"), find("GET app/chrome/tab/")]
        const [slot, clipboard, chrome] = endpointGroupsOf(endpoints, "/base/").map(node => node.outerHTML)
        // An application has a group of its own, named by its place under app/.
        assert.equal(chrome, `<optgroup label="app/chrome"><option value="3">GET    /base/app/chrome/tab/</option></optgroup>`)
        assert.equal(slot, `<optgroup label="slot"><option value="0">GET    /base/slot/</option><option value="2">POST   /base/slot/:slot/click</option></optgroup>`)
        assert.equal(clipboard, `<optgroup label="clipboard"><option value="1">GET    /base/clipboard</option></optgroup>`)
    })

    // The form promises that the command does what the request does, so each command is run and its request compared.
    it("sends nothing for a cookie name that a path cannot hold", () => {
        for (const cookie of ["", ".", ".."]) {
            const {path, refusal} = requestOf(find("DELETE app/chrome/tab/:id/cookie/:cookie"), {...VALUES, cookie})
            assert.equal(path, `app/chrome/tab/${VALUES.id}/cookie/:cookie`)
            assert.ok(refusal)
        }
    })

    // The form reads a field by its id, and of two elements with one id it takes the first.
    it("has one element for each field's id in the page, a control", () => {
        const html = readFileSync(new URL("../../packages/build/rootfs/opt/wayuse/htdocs/console/api/index.html", import.meta.url), "utf8")
        for (const field of [...SELECTS, ...INPUTS]) {
            const tags = [...html.matchAll(new RegExp(`<(\\w+)[^>]*\\sid="${field}"`, "g"))].map(([, tag]) => tag)
            assert.match(tags.join(" "), /^(input|select|textarea)$/, field)
        }
    })

    it("shows for each endpoint a command that sends the very request shown beside it", async () => {
        const server = createFakeServer()
        const sent: {method: string, path: string, body?: unknown}[] = []
        const fetch: typeof server.fetch = async (input, init) => {
            sent.push({method: init?.method ?? "GET", path: input.pathname.slice(1) + input.search, body: init?.body ? JSON.parse(String(init.body)) : undefined})
            return server.fetch(input, init)
        }

        for (const endpoint of ENDPOINTS) {
            const command = cliOf(endpoint, VALUES)
            if (!command || endpoint.method === "WS") continue

            // A command that reads its STDIN comes after the printf that gives it: printf %s <value> | npx wayuse ...
            const words = shellSplit(command)
            const pipe = words.indexOf("|")
            const stdin = pipe < 0 ? undefined : Readable.from([words[2]!])

            // Without "-o <file>" a capture goes to STDOUT, and the test writes no file.
            const args = words.slice(pipe + 3).filter((word, i, all) => word !== "-o" && all[i - 1] !== "-o")
            sent.length = 0
            await runCLI(args, {env: {WAYUSE_JWT: server.jwt}, stdin, stdout: {write: () => undefined}, stderr: {write: () => undefined}, fetch})

            const {method, path, body} = requestOf(endpoint, VALUES)
            assert.deepEqual(sent, [{method, path, body}], command)
        }
    })

    it("shows for a WebSocket a command that sends the very message shown beside it", async t => {
        const server = new WebSocketServer({host: "127.0.0.1", port: 0})
        t.after(() => server.close())
        await once(server, "listening")
        const sent: unknown[] = []
        server.on("connection", (ws, {url}) => ws.once("message", data => {
            sent.push({path: url!.slice(1), body: JSON.parse(String(data))})
            ws.close(1000)
        }))

        const {port} = server.address() as AddressInfo
        const args = shellSplit(cliOf(find("WS app/chrome/inspect"), VALUES)!).slice(2)
        const output = {write: (_: unknown, done?: () => void) => done?.()}
        assert.equal(await runCLI(args, {env: {WAYUSE_URL: `http://127.0.0.1:${port}`, WAYUSE_JWT: "x"}, stdout: output, stderr: output}), 0)
        assert.deepEqual(sent, [{path: "app/chrome/inspect", body: INSPECT}])
    })

    it("lists no endpoint the server does not have", async () => {
        const server = createFakeServer({config: resolveConfig({apps: {chrome: {}, opencode: {}, vscode: {}}, terminal: {ssh: {}}}, "wayuse.config.ts")})
        for (const endpoint of ENDPOINTS.filter(({method}) => method !== "WS")) {
            const {method, path, body} = requestOf(endpoint, VALUES)
            const res = await server.fetch(new URL(path, "http://wayuse.test/"), {method, headers: {authorization: `Bearer ${server.jwt}`, "content-type": "application/json"}, body: body && JSON.stringify(body)})
            assert.notEqual(res.status, 404, keyOf(endpoint))
            assert.notEqual(res.status, 401, keyOf(endpoint))
        }
    })
})
