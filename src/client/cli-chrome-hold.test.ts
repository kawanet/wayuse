import assert from "node:assert/strict"
import {describe, it, type TestContext} from "node:test"
import {type Answers, TAB_ID} from "../test-utils/cdp-server.ts"
import {waitFor} from "../test-utils/fake-chrome.ts"
import {createHoldServer} from "../test-utils/hold-server.ts"
import {runCLI} from "./cli.ts"

const TITLE = "client/cli-chrome-hold.test.ts"

describe(TITLE, () => {
    const setup = async (t: TestContext, answers?: Answers) => {
        const chrome = await createHoldServer(t, answers)
        const out: string[] = []
        const err: string[] = []
        const io = {
            env: {WAYUSE_URL: `http://${chrome.origin}`, WAYUSE_JWT: chrome.token},
            fetch: () => assert.fail("no request"),
            stdout: {write: (data: string | Uint8Array) => out.push(String(data))},
            stderr: {write: (data: string | Uint8Array) => err.push(String(data))},
        }
        const run = (...args: string[]) => runCLI(["chrome", "open", "https://example.com/", "--hold-window", ...args], io)
        return {...chrome, out, err, run, started: () => waitFor(() => out.length > 0)}
    }

    it("prints the tab at once, and ends as the tab closes", async t => {
        const {run, started, out, err, closeTab} = await setup(t)
        const code = run()
        await started()
        assert.equal(JSON.parse(out.join("")).id, TAB_ID)
        closeTab()
        assert.equal(await code, 0)
        assert.deepEqual([out.length, err], [1, []])
    })

    it("names the tab", async t => {
        const {run, started, out, closeTab, names} = await setup(t)
        const code = run("--tab", "@phone")
        await started()
        assert.equal(JSON.parse(out.join("")).name, "@phone")
        assert.equal(names.idOf("@phone"), TAB_ID)
        closeTab()
        assert.equal(await code, 0)
    })

    it("sends what the options say", async t => {
        const set: object[] = []
        const keep = (params: object) => {
            set.push(params)
            return {}
        }
        const {run, opened} = await setup(t, {"Emulation.setDeviceMetricsOverride": keep, "Emulation.setUserAgentOverride": keep})
        assert.equal(await run("--device", "phone", "--max-time", "50"), 0)
        const agent = {userAgent: "Mozilla/5.0 (iPhone)", platform: "iPhone"}
        assert.deepEqual(set, [agent, {width: 393, height: 852, deviceScaleFactor: 2, mobile: true}, agent])
        assert.equal(opened(), false)
    })

    it("tells why the server closed it", async t => {
        const {run, out, err, origin} = await setup(t)
        assert.equal(await run("--device", "tablet"), 95)
        assert.deepEqual([out, err], [[], [`ws://${origin}/app/chrome/hold closed: 1008 Unknown device: tablet\n`]])
    })
})
