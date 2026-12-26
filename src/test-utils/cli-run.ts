// A runCLI for the tests, which reaches a fake server and gathers what the CLI writes.

import type {CLIIO, Env} from "../client/cli-io.ts"
import {runCLI} from "../client/cli.ts"
import type {FakeServer} from "./fake-server.ts"

export const createRun = (server: FakeServer, {cwd}: {cwd?: string} = {}) => async (args: string[], env: Env = {WAYUSE_JWT: server.jwt}, load?: CLIIO["load"]) => {
    const out: (string | Uint8Array)[] = []
    const err: string[] = []
    const code = await runCLI(args, {env, stdout: {write: data => out.push(data)}, stderr: {write: data => err.push(String(data))}, fetch: server.fetch, load, cwd})
    return {code, out, stdout: out.join(""), stderr: err.join("")}
}
