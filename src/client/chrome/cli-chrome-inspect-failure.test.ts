import assert from "node:assert/strict"
import {EventEmitter, once} from "node:events"
import http from "node:http"
import type net from "node:net"
import {describe, it} from "node:test"
import {waitFor} from "../../test-utils/fake-chrome.ts"
import {at, createInspectRun} from "../../test-utils/inspect-run.ts"
import {runCLI} from "../cli.ts"

const TITLE = "client/chrome/cli-chrome-inspect-failure.test.ts"

describe(TITLE, () => {
    it("tells why the server closed it", async t => {
        const {run, stderr, origin} = await createInspectRun(t)
        assert.equal(await run(["--tab", "T"]), 95)
        assert.equal(stderr(), `ws://${origin}/app/chrome/inspect closed: 1008 Invalid tab: T\n`)
        assert.equal(await run(["--max-time", "0"]), 95)
        assert.match(stderr(), / closed: 1008 Invalid maxTime: 0 \(1 to 2147483647\)\n/)
    })

    it("fails as Chrome goes away, and prints what it has", async t => {
        const {run, started, request, response, crash, lines, stderr} = await createInspectRun(t)
        const code = run(["--res", "*"])
        await started()
        request("A", 1, "GET", "https://example.com/")
        response("A", 2)
        await waitFor(() => lines()[0] !== "")
        crash()
        assert.equal(await code, 95)
        assert.equal(lines()[1], `${at(2)} 0001 < HTTP/1.1 200 OK`)
        assert.match(stderr(), / closed: 1011 Chrome closed the connection\n/)
    })

    it("tells a connection cut on the way from one refused", async t => {
        const {run, started, cut, stderr, origin} = await createInspectRun(t)
        const code = run([])
        await started()
        cut()
        assert.equal(await code, 95)
        assert.equal(stderr(), `ws://${origin}/app/chrome/inspect closed: 1006\n`)
    })

    it("fails where the server refuses the WebSocket", async t => {
        const server = http.createServer((_req, res) => res.writeHead(404).end())
        server.on("upgrade", (_req, socket) => socket.end("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n"))
        t.after(() => server.close())
        await once(server.listen(0, "127.0.0.1"), "listening")
        const err: string[] = []
        const code = await runCLI(["chrome", "inspect", "--tab", "T"], {
            env: {WAYUSE_URL: `http://127.0.0.1:${(server.address() as net.AddressInfo).port}`},
            fetch: () => assert.fail("no request"),
            stdout: {
                write: (chunk, callback) => {
                    assert.equal(chunk, "")
                    callback?.()
                },
            },
            stderr: {write: chunk => err.push(String(chunk))},
        })
        assert.equal(code, 95)
        assert.match(err.join(""), /\/app\/chrome\/inspect refused the WebSocket\n/)
    })

    // Like process.stdout on a pipe, which tells the error of every write, each a while after the write.
    const brokenAfter = (count: number) => {
        const written: string[] = []
        const stdout = Object.assign(new EventEmitter(), {
            write: (chunk: string, callback?: (error?: Error) => void) => {
                const error = written.push(chunk) > count ? Object.assign(new Error("write EPIPE"), {code: "EPIPE"}) : undefined
                setTimeout(() => {
                    callback?.(error)
                    if (error) stdout.emit("error", error)
                }, 10)
            },
        })
        return {stdout, written}
    }

    it("ends as SIGPIPE does once the reader has left, whatever is still waiting", async t => {
        const {run, request, response} = await createInspectRun(t)
        const {stdout, written} = brokenAfter(1)
        const code = run(["--res", "*"], stdout)
        await waitFor(() => written.length === 1)
        for (const id of ["A", "B", "C"]) {
            request(id, 1, "GET", `https://example.com/${id}`)
            response(id, 2)
        }
        assert.equal(await code, 141)
        await new Promise(resolve => setTimeout(resolve, 50))
        assert.ok(stdout.listenerCount("error"), "a late error finds a listener")
    })

    it("ends as SIGPIPE does when the reader leaves before the last lines are out", async t => {
        const {run, request, response} = await createInspectRun(t)
        const {stdout, written} = brokenAfter(2)
        const code = run(["--max-time", "200", "--res", "*"], stdout)
        await waitFor(() => written.length === 1)
        request("A", 1, "GET", "https://example.com/")
        response("A", 2)
        assert.equal(await code, 141)
    })
})
