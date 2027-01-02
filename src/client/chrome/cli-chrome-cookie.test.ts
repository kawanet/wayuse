import assert from "node:assert/strict"
import {describe, it} from "node:test"
import {runCLI} from "../cli.ts"

const TITLE = "client/chrome/cli-chrome-cookie.test.ts"

const HOST = {name: "sid", value: "host-value", domain: "app.example.test", path: "/"}
const DOMAIN = {name: "sid", value: "domain-value", domain: ".example.test", path: "/"}

describe(TITLE, () => {
    // A server that answers every request with the cookies given, and notes what it was asked.
    const run = async (args: string[], data: object[] = [HOST]) => {
        const sent: string[] = []
        const out: (string | Uint8Array)[] = []
        const err: string[] = []
        const fetch = async (input: URL, init?: RequestInit) => {
            sent.push(`${init?.method ?? "GET"} ${input.pathname}`)
            return Response.json({data})
        }
        const code = await runCLI(args, {env: {}, fetch, stdout: {write: chunk => out.push(chunk)}, stderr: {write: chunk => err.push(String(chunk))}})
        return {code, sent, stdout: out.join(""), stderr: err.join("")}
    }

    it("sends one request for each command", async () => {
        const cases: [string[], string][] = [
            [["list"], "GET /app/chrome/tab/T/cookie/"],
            [["get", "sid"], "GET /app/chrome/tab/T/cookie/sid"],
            [["delete", "sid"], "DELETE /app/chrome/tab/T/cookie/sid"],
            [["clear"], "DELETE /app/chrome/tab/T/cookie/"],
        ]
        for (const [args, request] of cases) {
            const {code, sent} = await run(["chrome", "cookie", ...args, "--tab", "T"])
            assert.equal(code, 0, args.join(" "))
            assert.deepEqual(sent, [request])
        }
    })

    it("prints the value alone, or every cookie of the name as JSON", async () => {
        assert.equal((await run(["chrome", "cookie", "get", "sid", "--tab", "T"])).stdout, HOST.value)
        const {stdout} = await run(["chrome", "cookie", "get", "sid", "--tab", "T", "--format", "json"], [HOST, DOMAIN])
        assert.deepEqual(JSON.parse(stdout), [HOST, DOMAIN])
    })

    it("prints no value where a name has two cookies, and lists them", async () => {
        const {code, stdout, stderr} = await run(["chrome", "cookie", "get", "sid", "--tab", "T"], [HOST, DOMAIN])
        assert.equal(code, 95)
        assert.equal(stdout, "")
        assert.ok(stderr.startsWith("sid names 2 cookies; --format json prints them all:\n  app.example.test /\n  .example.test /\n"), stderr)
    })

    // Without --tab, so a request for the list of tabs would show too.
    it("refuses wrong arguments before any request", async () => {
        for (const args of [[], ["set", "sid"], ["list", "sid"], ["clear", "sid"], ["get"], ["delete"], ["delete", "sid", "theme"]]) {
            const {code, sent} = await run(["chrome", "cookie", ...args])
            assert.equal(code, 95, args.join(" "))
            assert.deepEqual(sent, [], args.join(" "))
        }
    })
})
