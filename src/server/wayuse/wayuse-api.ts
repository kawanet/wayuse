import {Hono} from "hono"
import {hasRun, hasSsh} from "../../config/features.ts"
import type {ServerDeps} from "../deps.ts"
import {checkParams} from "../utils/check-params.ts"
import {getStatus} from "./status.ts"

/**
 * The routes of /wayuse/: what the server tells of itself, apart from the screens and the applications.
 */
export const createWayuseApp = ({config}: Pick<ServerDeps, "config">): Hono => {
    const app = new Hono()

    // Publish only the label of each command and no key. The same config resolves names for /run.
    const {terminal} = config
    const run = hasRun(config) && Object.fromEntries(Object.entries(config.terminal.run).map(([name, {description}]) => [name, {description}]))
    const ssh = hasSsh(config) && (config.terminal.ssh.inheritContext ? {inheritContext: true} : {})
    const published = terminal ? {...config, terminal: {...terminal, ...(run && {run}), ...(ssh && {ssh})}} : config
    app.get("/wayuse/config", c => {
        checkParams(c.req.query(), {})
        return c.json(published)
    })

    // Read anew each time, and a figure from a cache would pass for the present one.
    app.get("/wayuse/status", async c => {
        checkParams(c.req.query(), {})
        return c.json(await getStatus(), 200, {"cache-control": "no-store"})
    })

    return app
}
