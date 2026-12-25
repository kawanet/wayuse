import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {Readable} from "node:stream"
import {describe, it} from "node:test"
import {resolveConfig} from "../build/config.ts"
import {runCLI} from "../client/cli.ts"
import {createFakeServer} from "../test-utils/fake-server.ts"
import {type Values, CLICKABLE, ENDPOINTS, INPUTS, SELECTS, cliOf, endpointGroupsOf, endpointsFor, fieldsOf, keyOf, optionsOf, requestOf} from "./api-endpoints.ts"

const TITLE = "console/api-endpoints.test.ts"

const find = (key: string) => ENDPOINTS.find(endpoint => keyOf(endpoint) === key)!

// Splits a command as a POSIX shell would, for the words cliOf() writes: bare, or in single quotes.
const shellSplit = (command: string): string[] =>
    [...command.matchAll(/(?:'((?:[^']|'\\'')*)'|(\S+))/g)].map(([, quoted, bare]) => (quoted != null ? quoted.replaceAll(`'\\''`, "'") : bare!))

const VALUES: Values = {
    slot: "HEADLESS-2", id: "0123456789ABCDEF0123456789ABCDEF", url: "https://example.test/?a=1&b=2", width: "1024", height: "768", context: "temporary",
    x: "100", y: "200", button: "ctrl+button1", keys: "ctrl+l .. Return", text: "it's a text", key: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI0example user@example.test", expression: "document.title",
}

describe(TITLE, () => {
    it("puts the values into the path, and into the body as numbers where they are", () => {
        assert.deepEqual(requestOf(find("GET slot/:slot/capture.png"), VALUES), {method: "GET", path: "slot/HEADLESS-2/capture.png"})
        assert.deepEqual(requestOf(find("POST slot/:slot/click"), VALUES), {method: "POST", path: "slot/HEADLESS-2/click", body: {x: 100, y: 200, button: "ctrl+button1"}})
        assert.deepEqual(requestOf(find("POST ssh/authorized_keys"), VALUES), {method: "POST", path: "ssh/authorized_keys", body: {key: VALUES.key}})
        assert.deepEqual(requestOf(find("PUT app/chrome/tab/"), VALUES).body, {url: VALUES.url, slot: "HEADLESS-2", width: 1024, height: 768, context: "temporary"})
    })

    it("leaves an empty value out of the body, for the server to fill in", () => {
        assert.deepEqual(requestOf(find("PUT app/chrome/tab/"), {url: "about:blank", slot: "", width: "", height: "", context: ""}).body, {url: "about:blank"})
    })

    it("writes the wayuse command, with quotes where a shell needs them", () => {
        assert.equal(cliOf(find("GET slot/"), VALUES), "npx wayuse slot list")
        assert.equal(cliOf(find("POST slot/:slot/key"), VALUES), "npx wayuse slot key 'ctrl+l .. Return' --slot HEADLESS-2")
        assert.equal(cliOf(find("PUT clipboard"), VALUES), `printf %s 'it'\\''s a text' | npx wayuse clipboard set`)
        assert.equal(cliOf(find("POST app/chrome/tab/"), VALUES), "npx wayuse chrome open 'https://example.test/?a=1&b=2' --new-window --slot HEADLESS-2 --size 1024x768 --context temporary")
        assert.equal(cliOf(find("POST ssh/authorized_keys"), VALUES), undefined)
        assert.equal(cliOf(find("GET ok"), VALUES), undefined)
    })

    it("drops an option whose value is empty, and keeps an empty argument", () => {
        assert.equal(cliOf(find("PUT app/chrome/tab/"), {url: "about:blank", width: "1024"}), "npx wayuse chrome open about:blank")
        assert.equal(cliOf(find("PUT clipboard"), {text: ""}), "printf %s '' | npx wayuse clipboard set")
    })

    it("lists each endpoint once, and takes only fields the form has", () => {
        assert.equal(new Set(ENDPOINTS.map(keyOf)).size, ENDPOINTS.length)
        const html = readFileSync(new URL("../../packages/build/assets/rootfs/opt/wayuse/htdocs/console/api/index.html", import.meta.url), "utf8")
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
        assert.ok(!keys({auth: false, terminal: {ssh: {}}}).includes("POST ssh/authorized_keys"))
        assert.ok(!keys({auth: false, terminal: {ssh: {}}}).includes("POST auth/ticket"))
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
    it("shows for each endpoint a command that sends the very request shown beside it", async () => {
        const server = createFakeServer()
        const sent: {method: string, path: string, body?: unknown}[] = []
        const fetch: typeof server.fetch = async (input, init) => {
            sent.push({method: init?.method ?? "GET", path: input.pathname.slice(1), body: init?.body ? JSON.parse(String(init.body)) : undefined})
            return server.fetch(input, init)
        }

        for (const endpoint of ENDPOINTS) {
            const command = cliOf(endpoint, VALUES)
            if (!command) continue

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

    it("lists no endpoint the server does not have", async () => {
        const server = createFakeServer({config: resolveConfig({apps: {chrome: {}, opencode: {}, vscode: {}}, terminal: {ssh: {}}}, "wayuse.config.ts")})
        for (const endpoint of ENDPOINTS) {
            const {method, path, body} = requestOf(endpoint, VALUES)
            const res = await server.fetch(new URL(path, "http://wayuse.test/"), {method, headers: {authorization: `Bearer ${server.jwt}`, "content-type": "application/json"}, body: body && JSON.stringify(body)})
            assert.notEqual(res.status, 404, keyOf(endpoint))
            assert.notEqual(res.status, 401, keyOf(endpoint))
        }
    })
})
