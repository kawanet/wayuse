// Runs chrome inspect for the tests against the WebSocket of the server, with a stand-in for Chrome behind it.

import {mkdtemp, rm, writeFile} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {PassThrough} from "node:stream"
import type {TestContext} from "node:test"
import type {Output} from "../client/cli-io.ts"
import {runCLI} from "../client/cli.ts"
import {waitFor} from "./fake-chrome.ts"
import {type Answers, EPOCH, TAB, createInspectServer} from "./inspect-server.ts"

/** The time of a line, some seconds after EPOCH. */
export const at = (sec: number) => new Date(EPOCH + sec * 1000).toISOString()

export const createInspectRun = async (t: TestContext, answers?: Answers) => {
    const chrome = await createInspectServer(t, answers)
    const requests: string[] = []
    const fetch = async (input: URL) => {
        requests.push(input.pathname)
        return Response.json({data: [TAB]})
    }
    const out = new PassThrough()
    const err = new PassThrough()
    const dir = await mkdtemp(join(tmpdir(), "wayuse-inspect-"))
    t.after(() => rm(dir, {recursive: true, force: true}))
    const envFile = join(dir, "test.env")
    await writeFile(envFile, `WAYUSE_URL=http://${chrome.origin}\nWAYUSE_JWT=${chrome.token}\n`)
    const run = (args: string[], stdout: Output = out) => runCLI(["--env-file", envFile, "chrome", "inspect", ...args], {env: {}, fetch, stdout, stderr: err})
    let text = ""
    out.on("data", chunk => {
        text += chunk
    })
    return {
        ...chrome, dir, requests, run,
        started: () => waitFor(() => /0000 \(start\)/.test(text)),
        // Without the lines of the start and the end, whose times are the ones of this test.
        lines: () => text.replace(/^\S+ 0000 .*\n/gm, "").trimEnd().split("\n"),
        text: () => text,
        stderr: () => String(err.read() ?? ""),
    }
}
