import {Hono} from "hono"
import {readFile} from "node:fs/promises"
import {join} from "node:path"
import type {WayuseClient} from "wayuse"
import {OPENCODE_PASSWORD_FILE} from "../defaults.ts"
import type {ServerDeps} from "../deps.ts"
import {HttpError} from "../http-error.ts"
import {checkBody} from "../utils/check-params.ts"

type Deps = Pick<ServerDeps, "opencodeOrigin" | "runtimeDir">

const PAIR_TIMEOUT_MSEC = 5_000

// opencode is installed at its first start and started again by the supervisor, so each failure is a 503: the client may try again.
const pair = async ({opencodeOrigin, runtimeDir}: Deps): Promise<WayuseClient.OpencodePair> => {
    // Read anew each time, as this server may start before opencode has written it.
    const password = await readFile(join(runtimeDir, OPENCODE_PASSWORD_FILE), "utf8").catch(() => {
        throw new HttpError(503, "opencode has not started yet")
    })

    const res = await fetch(`${opencodeOrigin}/api/pair`, {
        method: "POST",
        headers: {authorization: `Basic ${btoa(`opencode:${password}`)}`, "content-type": "application/json"},
        body: "{}",
        signal: AbortSignal.timeout(PAIR_TIMEOUT_MSEC),
    }).catch(error => {
        throw new HttpError(503, `opencode is not running: ${error?.cause?.code || error}`)
    })
    if (!res.ok) throw new HttpError(503, `opencode returned ${res.status}`)

    const {code, expires_in} = await res.json() as WayuseClient.OpencodePair
    return {code, expires_in}
}

/**
 * The routes of /app/opencode/: a one-use code, for a browser to sign in to opencode without its password.
 */
export const createOpencodeApp = (deps: Deps): Hono => {
    const app = new Hono()

    app.post("/app/opencode/pair", async c => {
        await checkBody(c, {})
        return c.json(await pair(deps), 200, {"cache-control": "no-store"})
    })

    return app
}
