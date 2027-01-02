import assert from "node:assert/strict"
import {readdir} from "node:fs/promises"
import {join} from "node:path"
import {describe, it} from "node:test"
import {waitFor} from "../../test-utils/fake-chrome.ts"
import {at, createInspectRun} from "../../test-utils/inspect-run.ts"
import {TAB} from "../../test-utils/inspect-server.ts"

const TITLE = "client/chrome/cli-chrome-inspect.test.ts"

describe(TITLE, () => {
    it("tells the start with the page of the tab, and ends as the tab closes", async t => {
        const {run, started, closeTab, text, requests} = await createInspectRun(t)
        const code = run([])
        await started()
        assert.match(text(), /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z 0000 \(start\) https:\/\/example\.com\/login\?\.\.\.\n$/)
        closeTab()
        assert.equal(await code, 0)
        assert.match(text(), /\n\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z 0000 \(end\) .+\n$/)
        assert.deepEqual(requests, ["/app/chrome/tab/"])
    })

    it("prints the lines alone without options", async t => {
        const {run, started, event, request, response, closeTab, lines, requests} = await createInspectRun(t)
        const code = run(["--tab", TAB.id])
        await started()
        request("A", 1, "GET", "https://example.com/?token=secret")
        response("A", 2, {"set-cookie": "sid=secret"})
        request("B", 3, "GET", "https://example.com/refused")
        event("Network.loadingFailed", {requestId: "B", timestamp: 4, errorText: "net::ERR_CONNECTION_REFUSED"}, "page")
        closeTab()
        assert.equal(await code, 0)
        assert.deepEqual(lines(), [`${at(1)} 0001 GET https://example.com/?...`, `${at(2)} 0001 < HTTP/1.1 200 OK`, `${at(3)} 0002 GET https://example.com/refused`, `${at(4)} 0002 < net::ERR_CONNECTION_REFUSED`])
        assert.deepEqual(requests, [])
    })

    it("prints what the options choose, and keeps the order while a body is on its way", async t => {
        const {run, started, event, request, response, closeTab, lines} = await createInspectRun(t, {
            A: {postData: "{\"id\":1}", body: "{\"ok\":true}\n", base64Encoded: false},
            B: {body: Buffer.from([0, 1, 2]).toString("base64"), base64Encoded: true},
            C: new Error("No resource with given identifier found"),
        })
        const code = run(["--url", "*/api*", "--url", "*.png", "--query", "e*", "--header", "x-*", "--req", "application/json", "--res", "*"])
        await started()
        request("A", 1, "POST", "https://example.com/api?en=view&dl=x", {hasPostData: true})
        response("A", 2, {"x-id": "7", "content-type": "application/json; charset=utf-8"})
        event("Network.loadingFinished", {requestId: "A"}, "page")
        request("B", 3, "GET", "https://example.com/a.png")
        response("B", 4)
        event("Network.loadingFinished", {requestId: "B"}, "page")
        request("C", 5, "GET", "https://example.com/api/gone")
        response("C", 6)
        event("Network.loadingFinished", {requestId: "C"}, "page")
        request("D", 7, "GET", "https://example.com/other")
        await waitFor(() => lines().includes("{\"ok\":true}") && /0003 < \(no body\)/.test(lines().join("\n")))
        closeTab()
        assert.equal(await code, 0)
        // A body follows the lines of its own exchange.
        const blocks: Record<string, string[]> = {}
        let no = ""
        for (const line of lines()) {
            no = /^\S+Z (\d{4}) /.exec(line)?.[1] ?? no
            blocks[no] = [...blocks[no] ?? [], line]
        }
        assert.deepEqual(blocks["0001"], [
            `${at(1)} 0001 POST https://example.com/api?...`,
            `${at(1)} 0001 ? en=view`,
            "{\"id\":1}",
            `${at(2)} 0001 < HTTP/1.1 200 OK`,
            `${at(2)} 0001 < x-id: 7`,
            "{\"ok\":true}",
        ])
        assert.deepEqual(blocks["0002"]?.slice(1), [`${at(4)} 0002 < HTTP/1.1 200 OK`, `${at(4)} 0002 < (binary 3 bytes)`])
        assert.deepEqual(blocks["0003"]?.slice(1), [`${at(6)} 0003 < HTTP/1.1 200 OK`, `${at(6)} 0003 < (no body)`])
        assert.equal(blocks["0004"], undefined)
    })

    it("prints what is left as the time is up", async t => {
        const {run, started, request, response, lines} = await createInspectRun(t)
        const code = run(["--max-time", "300", "--res", "*"])
        await started()
        request("A", 1, "GET", "https://example.com/events")
        response("A", 2)
        assert.equal(await code, 0)
        assert.deepEqual(lines(), [`${at(1)} 0001 GET https://example.com/events`, `${at(2)} 0001 < HTTP/1.1 200 OK`])
    })

    it("ends with the response of the one request it waits for", async t => {
        const {run, started, request, response, lines} = await createInspectRun(t)
        const code = run(["--url", "*/login*", "--max-count", "1"])
        await started()
        request("A", 1, "GET", "https://example.com/")
        response("A", 2)
        request("B", 3, "POST", "https://example.com/login")
        response("B", 4)
        assert.equal(await code, 0)
        assert.deepEqual(lines(), [`${at(3)} 0002 POST https://example.com/login`, `${at(4)} 0002 < HTTP/1.1 200 OK`])
    })

    it("refuses wrong arguments before any request", async t => {
        const {dir, run, requests, stderr} = await createInspectRun(t)
        const missing = join(dir, "missing")
        for (const args of [["--res", "*", "-d", missing], ["--res", "*", "-d", join(dir, "test.env")], ["--res", "*", "--dir", ""], ["-d", dir], ["--res", "*", "-o", dir], ["--max-time", "1.5"], ["--max-time", "load"], ["--max-time", ""], ["--max-time", "9".repeat(400)], ["--max-count", "-1"], ["--max-count", "all"], ["https://example.com/"], ["--format", "json"]]) {
            assert.equal(await run(args), 95, args.join(" "))
        }
        assert.deepEqual(requests, [])
        const text = stderr()
        assert.ok(text.includes(`${missing}: no such directory\n`))
        assert.match(text, /-d saves the bodies that --req and --res choose\n/)
        assert.match(text, /chrome inspect takes no --output\n/)
        await assert.rejects(readdir(missing), {code: "ENOENT"})
        assert.match(text, /--max-time takes milliseconds: 1\.5\n/)
        assert.match(text, /--max-count takes a number: all\n/)
    })
})
