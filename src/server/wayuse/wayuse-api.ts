import {Hono} from "hono"
import type {ServerDeps} from "../deps.ts"
import {getStatus} from "./status.ts"

/**
 * The routes of /wayuse/: what the server tells of itself, apart from the screens and the applications.
 */
export const createWayuseApp = ({config}: Pick<ServerDeps, "config">): Hono => {
    const app = new Hono()

    // Publish only the label of each entry. The same config resolves names for /run.
    const run = config.terminal?.run
    const visible = run ? Object.fromEntries(Object.entries(run).map(([name, {description}]) => [name, {description}])) : undefined
    const published = visible ? {...config, terminal: {...config.terminal, run: visible}} : config
    app.get("/wayuse/config", c => c.json(published))

    // Read anew each time, and a figure from a cache would pass for the present one.
    app.get("/wayuse/status", async c => c.json(await getStatus(), 200, {"cache-control": "no-store"}))

    return app
}
