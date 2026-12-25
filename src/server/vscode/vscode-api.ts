import {Hono} from "hono"
import {readFile} from "node:fs/promises"
import {join} from "node:path"
import type {WayuseClient} from "wayuse"
import {VSCODE_TOKEN_FILE} from "../defaults.ts"
import type {ServerDeps} from "../deps.ts"
import {HttpError} from "../http-error.ts"

type Deps = Pick<ServerDeps, "runtimeDir">

// VS Code is installed at its first start, so a missing file is a 503: the client may try again.
const tokenOf = async ({runtimeDir}: Deps): Promise<WayuseClient.VscodeToken> => {
    // Read anew each time, as this server may start before VS Code has written it.
    const token = await readFile(join(runtimeDir, VSCODE_TOKEN_FILE), "utf8").catch(() => {
        throw new HttpError(503, "VS Code has not started yet")
    })
    return {token: token.trim()}
}

/**
 * The routes of /app/vscode/: the connection token, for a browser to sign in to VS Code.
 */
export const createVscodeApp = (deps: Deps): Hono => {
    const app = new Hono()

    app.get("/app/vscode/token", async c => c.json(await tokenOf(deps), 200, {"cache-control": "no-store"}))

    return app
}
