import assert from "node:assert/strict"
import {describe, it} from "node:test"
import {resolveConfig} from "../build/config.ts"
import {PNG_SIGNATURE, createFakeServer, fakeExec} from "../test-utils/fake-server.ts"
import {ED25519_LINE} from "../test-utils/ssh-public-keys.ts"
import {ApiError, createClient} from "./api-client.ts"

const TITLE = "api/api-client.test.ts"

// The client's functions against the real routes: each test covers both ends of one API.
describe(TITLE, () => {
    const server = createFakeServer()
    const client = createClient({url: "http://wayuse.test/", token: server.jwt, fetch: server.fetch})

    const refusal = (status: number, message: RegExp) => (error: unknown): boolean =>
        error instanceof ApiError && error.status === status && message.test(error.message)

    it("getMe() returns the claims of its own token", async () => {
        assert.deepEqual(await client.getMe(), {aud: "wayuse", sub: "user@example.test", iat: 1})
    })

    it("getConfig() returns the resolved configuration", async () => {
        assert.deepEqual(await client.getConfig(), server.config)
    })

    it("publishes names and descriptions without exposing or changing the command lines", async () => {
        const run = {bash: {command: "/bin/bash"}, session: {command: "tmux attach || tmux", description: "Resume"}}
        const config = resolveConfig({terminal: {exec: {}, run}}, "wayuse.config.ts")
        const {jwt, fetch} = createFakeServer({config})
        const published = await createClient({url: "http://wayuse.test/", token: jwt, fetch}).getConfig()
        assert.deepEqual(published.terminal, {exec: {}, run: {bash: {}, session: {description: "Resume"}}})
        assert.deepEqual(config.terminal?.run, run)
    })

    it("publishes no key of SSH", async () => {
        const config = resolveConfig({terminal: {ssh: {inheritContext: true, authorizedKeys: [ED25519_LINE]}}}, "wayuse.config.ts")
        const {jwt, fetch} = createFakeServer({config})
        const published = await createClient({url: "http://wayuse.test/", token: jwt, fetch}).getConfig()
        assert.deepEqual(published.terminal, {ssh: {inheritContext: true}})
        assert.deepEqual(config.terminal?.ssh?.authorizedKeys, [ED25519_LINE])
    })

    it("getSlots() returns every screen by number, with its windows", async () => {
        const slots = await client.getSlots()
        assert.deepEqual(slots.map(slot => slot.id), ["HEADLESS-1", "HEADLESS-2"])
        assert.deepEqual(slots.map(slot => slot.sway.windows.length), [0, 1])
        assert.deepEqual(slots.map(slot => slot.wayvnc?.clients), [0, 0])
        assert.deepEqual(slots[0]!.sway.output.rect, {x: 0, y: 0, width: 1280, height: 960})
    })

    it("getSlot() returns one screen", async () => {
        const slot = await client.getSlot("HEADLESS-2")
        assert.equal(slot.id, "HEADLESS-2")
        assert.equal(slot.sway.windows[0]!.app_id, "google-chrome")
    })

    it("getSlot() rejects a screen that does not exist, and a name that is not a screen's", async () => {
        await assert.rejects(client.getSlot("HEADLESS-9"), refusal(404, /Slot not found: HEADLESS-9/))
        await assert.rejects(client.getSlot("DP-1"), refusal(400, /Invalid slot: DP-1/))
    })

    it("captureSlot() returns the PNG as bytes", async () => {
        assert.deepEqual(Buffer.from(await client.captureSlot("HEADLESS-1")), PNG_SIGNATURE)
        await assert.rejects(client.captureSlot("HEADLESS-9"), refusal(404, /unknown output/))
    })

    it("rejects with the server's own message when the token is refused", async () => {
        const anonymous = createClient({url: "http://wayuse.test/", fetch: server.fetch})
        await assert.rejects(anonymous.getSlots(), refusal(401, /^invalid token$/))
        await assert.rejects(anonymous.captureSlot("HEADLESS-1"), refusal(401, /^invalid token$/))
    })

    it("takes the token from a function, asked again for each request", async () => {
        let asked = 0
        const lazy = createClient({url: "http://wayuse.test/", token: async () => (++asked, server.jwt), fetch: server.fetch})
        await lazy.getMe()
        await lazy.getMe()
        assert.equal(asked, 2)
    })

    // A reverse proxy may serve the routes under a prefix.
    it("keeps a path ahead of the routes, with or without its last slash", async () => {
        for (const url of ["http://wayuse.test/some/prefix/", "http://wayuse.test/some/prefix"]) {
            const paths: string[] = []
            const prefixed = createClient({
                url, token: server.jwt, fetch: (input, init) => {
                    paths.push(input.pathname)
                    return server.fetch(new URL(input.pathname.replace("/some/prefix", ""), input), init)
                },
            })
            await prefixed.getSlot("HEADLESS-1")
            assert.deepEqual(paths, ["/some/prefix/slot/HEADLESS-1"])
        }
    })

    it("answers 503 while sway cannot be reached", async () => {
        const broken = createFakeServer({
            exec: async () => {
                throw new Error("Unable to connect")
            },
        })
        const of = createClient({url: "http://wayuse.test/", token: broken.jwt, fetch: broken.fetch})
        await assert.rejects(of.getSlots(), refusal(503, /sway: Unable to connect/))
    })

    it("lists a screen whose wayvnc is started again, with its wayvnc as null", async () => {
        const restarting = createFakeServer({
            exec: async (file, args) => {
                if (file === "wayvncctl" && args[0] === "--socket=/run/test/wayvncctl-1") throw new Error("Connection refused")
                return fakeExec(file, args)
            },
            vncPort: () => 9,
        })
        const of = createClient({url: "http://wayuse.test/", token: restarting.jwt, fetch: restarting.fetch})
        assert.deepEqual((await of.getSlots()).map(slot => slot.wayvnc), [null, {clients: 0}])
        assert.deepEqual((await of.getSlot("HEADLESS-2")).wayvnc, {clients: 0})
        // Input goes through the wayvnc itself, so the client may try again.
        await assert.rejects(of.clickSlot("HEADLESS-1", {x: 0, y: 0}), refusal(503, /^wayvnc \d+: /))
    })

    it("answers an error it did not expect with a 500, and logs the stack", async () => {
        const broken = createFakeServer({
            exec: async (file, args) => {
                if (file === "wayvncctl") return Buffer.from("boom")
                return fakeExec(file, args)
            },
        })
        const of = createClient({url: "http://wayuse.test/", token: broken.jwt, fetch: broken.fetch})
        await assert.rejects(of.getSlots(), refusal(500, /boom/))
        assert.match(broken.lines.join(""), /^SyntaxError: .*boom.*\n {4}at /m)
    })

    it("clearSlot() asks sway to close each window of the slot, and returns the slot once it is empty", async () => {
        const commands: string[] = []
        let killed = false
        const sway = createFakeServer({
            exec: async (file, args) => {
                if (args[1]?.startsWith("[con_id=")) {
                    commands.push(args[1])
                    killed = true
                    return Buffer.from(`[{"success": true}]`)
                }
                const stdout = await fakeExec(file, args)
                // Once killed, the same tree without its one window.
                return killed && args.includes("get_tree") ? Buffer.from(stdout.toString().replace(/"pid": \d+/, `"pid": null`)) : stdout
            },
        })
        const of = createClient({url: "http://wayuse.test/", token: sway.jwt, fetch: sway.fetch})

        const slot = await of.clearSlot("HEADLESS-2")
        assert.equal(commands.length, 1)
        assert.match(commands[0]!, /^\[con_id=\d+\] kill$/)
        assert.deepEqual(slot.sway.windows, [])
        assert.match(sway.lines.join(""), /^HEADLESS-2 kill \d+ google-chrome Example Domain - Google Chrome$/m)

        await assert.rejects(of.clearSlot("HEADLESS-9"), refusal(404, /Slot not found/))
    })

    it("has no route under /app/chrome/ in an image without Chrome", async () => {
        const bare = createFakeServer({config: resolveConfig({}, "wayuse.config.ts")})
        const of = createClient({url: "http://wayuse.test/", token: bare.jwt, fetch: bare.fetch})
        await assert.rejects(of.getChromeTabs(), refusal(404, /^Application not installed: chrome$/))
        await assert.rejects(of.openChromeTab({url: "about:blank"}), refusal(404, /^Application not installed: chrome$/))
        assert.equal((await of.getSlots()).length, 2)
    })

    it("refuses a wrong request to Chrome before it reaches for Chrome", async () => {
        await assert.rejects(client.getChromeTab("nosuch"), refusal(400, /^Invalid tab: nosuch$/))
        await assert.rejects(client.getChromeTab("@nosuch"), refusal(404, /^Tab not found: @nosuch$/))
        await assert.rejects(client.captureChromeTab("nosuch"), refusal(400, /^Invalid tab/))
        await assert.rejects(client.captureChromeHtml("nosuch"), refusal(400, /^Invalid tab/))
        await assert.rejects(client.captureChromeTab("0123456789ABCDEF0123456789ABCDEF", {height: 20000}), refusal(400, /^Invalid height: 20000/))
        await assert.rejects(client.evaluateChromeTab("0".repeat(32), " "), refusal(400, /^Invalid expression/))
        await assert.rejects(client.clickChromeTab("0".repeat(32), {x: NaN, y: 0}), refusal(400, /^Invalid x/))
        await assert.rejects(client.openChromeTab({url: "file:///etc/passwd"}), refusal(400, /^Invalid url/))
        await assert.rejects(client.openChromeTab({url: "about:blank", width: 100, height: 100}), refusal(400, /^Invalid width/))
    })

    // A name goes into the path, where "/", "?" and "%" must not change which route is reached.
    it("reaches the cookie routes of a tab, whatever characters a name has", async () => {
        const id = "0".repeat(32)
        const calls = [() => client.getChromeCookies(id), () => client.getChromeCookie(id, "a/b?c%41"), () => client.deleteChromeCookie(id, "a b"), () => client.clearChromeCookies(id)]
        for (const call of calls) await assert.rejects(call(), refusal(503, /^Chrome is not running/))
        await assert.rejects(client.getChromeCookies("nosuch"), refusal(400, /^Invalid tab/))
    })

    it("sends nothing for a cookie name that would make the path of every cookie", async () => {
        const sent: unknown[] = []
        const of = createClient({
            url: "http://wayuse.test/", fetch: async input => {
                sent.push(input)
                return new Response()
            },
        })
        for (const name of ["", ".", ".."]) {
            await assert.rejects(of.getChromeCookie("0".repeat(32), name), refusal(400, /^Invalid cookie name/))
            await assert.rejects(of.deleteChromeCookie("0".repeat(32), name), refusal(400, /^Invalid cookie name/))
        }
        assert.deepEqual(sent, [])
    })

    it("answers 503 while Chrome cannot be reached", async () => {
        await assert.rejects(client.getChromeTabs(), refusal(503, /^Chrome is not running/))
        await assert.rejects(client.evaluateChromeTab("0".repeat(32), "1 + 1"), refusal(503, /^Chrome is not running/))
    })
})
