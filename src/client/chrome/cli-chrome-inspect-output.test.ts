import assert from "node:assert/strict"
import {mkdir, readFile, readdir, writeFile} from "node:fs/promises"
import {join} from "node:path"
import {describe, it} from "node:test"
import {waitFor} from "../../test-utils/fake-chrome.ts"
import {at, createInspectRun} from "../../test-utils/inspect-run.ts"

const TITLE = "client/chrome/cli-chrome-inspect-output.test.ts"

describe(TITLE, () => {
    it("saves the bodies in a directory, and prints their names instead", async t => {
        const JSON_TEXT = "{\"id\":1}"
        const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0])
        const {dir, run, started, event, request, response, closeTab, lines} = await createInspectRun(t, {
            A: {postData: Buffer.from(JSON_TEXT).toString("base64"), body: JPEG.toString("base64"), base64Encoded: true},
            B: new Error("No resource with given identifier found"),
        })
        const bodies = join(dir, "bodies")
        await mkdir(bodies)
        await writeFile(join(bodies, "0001.json"), "from an earlier run")
        await writeFile(join(bodies, "other.txt"), "other")
        const code = run(["--req", "*", "--res", "*", "-d", bodies])
        await started()
        request("A", 1, "POST", "https://example.com/api/login?next=/a.html", {hasPostData: true, headers: {"content-type": "application/json"}})
        response("A", 2, {"content-type": "image/jpeg"})
        event("Network.loadingFinished", {requestId: "A"}, "page")
        request("B", 3, "GET", "https://example.com/gone")
        response("B", 4)
        event("Network.loadingFinished", {requestId: "B"}, "page")
        await waitFor(() => /0001 < \(saved/.test(lines().join("\n")) && /0002 < \(no body\)/.test(lines().join("\n")))
        closeTab()
        assert.equal(await code, 0)
        assert.deepEqual(lines().filter(line => / 0001 /.test(line)), [
            `${at(1)} 0001 POST https://example.com/api/login?...`,
            `${at(1)} 0001 > (saved 0001.json)`,
            `${at(2)} 0001 < HTTP/1.1 200 OK`,
            `${at(2)} 0001 < (saved 0001-login.jpeg)`,
        ])
        assert.deepEqual((await readdir(bodies)).sort(), ["0001-login.jpeg", "0001.json", "other.txt"])
        assert.equal(await readFile(join(bodies, "0001.json"), "utf8"), JSON_TEXT)
        assert.deepEqual(await readFile(join(bodies, "0001-login.jpeg")), JPEG)
    })

    it("ends as a body cannot be saved", async t => {
        const {dir, run, started, event, request, response, lines, stderr} = await createInspectRun(t, {A: {body: "a", base64Encoded: false}})
        await mkdir(join(dir, "0001-a.html"))
        const code = run(["--res", "*", "--dir", dir])
        await started()
        request("A", 1, "GET", "https://example.com/a")
        response("A", 2, {"content-type": "text/html"})
        event("Network.loadingFinished", {requestId: "A"}, "page")
        assert.equal(await code, 95)
        assert.match(stderr(), /EISDIR.*0001-a\.html/)
        assert.doesNotMatch(lines().join("\n"), /saved/)
    })
})
