import {Hono} from "hono"
import type {WayuseClient} from "wayuse"
import {hasScreen} from "../../config/features.ts"
import type {ServerDeps} from "../deps.ts"
import {HttpError} from "../http-error.ts"
import {type RulesOf, checkBody, checkParams} from "../utils/check-params.ts"
import {clickSlot, keySlot} from "./slot-input.ts"
import {checkSlotSize} from "./slot-size.ts"
import {captureSlot, clearSlot, getSlot, getSlots, resizeSlot} from "./slot.ts"

const CLICK = {
    x: true,
    y: true,
    button: false,
} as const satisfies RulesOf<WayuseClient.SlotClickRequest>

const RESIZE = {width: true, height: true} as const satisfies RulesOf<WayuseClient.SlotResizeRequest>

/**
 * The routes of /slot/: what sway, wayvnc and grim do for a screen, whatever application is on it.
 */
export const createSlotApp = (deps: ServerDeps): Hono => {
    const app = new Hono()

    // The list has no screen in it then, and sway is not there to ask.
    if (!hasScreen(deps.config)) {
        app.get("/slot/", c => {
            checkParams(c.req.query(), {})
            return c.json({data: []} satisfies WayuseClient.SlotList)
        })
        app.all("/slot/:id/*", c => {
            throw new HttpError(404, `Slot not found: ${c.req.param("id")}`)
        })
        return app
    }

    app.get("/slot/", async c => {
        checkParams(c.req.query(), {})
        return c.json({data: await getSlots(deps)} satisfies WayuseClient.SlotList)
    })

    app.get("/slot/:id", async c => {
        checkParams(c.req.query(), {})
        return c.json(await getSlot(deps, c.req.param("id")))
    })

    app.get("/slot/:id/capture.png", async c => {
        checkParams(c.req.query(), {})
        const png = await captureSlot(deps, c.req.param("id"))
        // The screen changes between two captures, so none may be served from a cache.
        return c.body(new Uint8Array(png), 200, {"content-type": "image/png", "cache-control": "no-store"})
    })

    app.delete("/slot/:id", async c => {
        checkParams(c.req.query(), {})
        const id = c.req.param("id")
        await deps.locks.withSlot(id, () => clearSlot(deps, id))
        return c.json(await getSlot(deps, id))
    })

    app.post("/slot/:id/click", async c => {
        const id = c.req.param("id")
        const {x, y, button = "button1"} = await checkBody(c, CLICK)
        if (!Number.isInteger(x) || (x as number) < 0) throw new HttpError(400, `Invalid x: ${JSON.stringify(x)}`)
        if (!Number.isInteger(y) || (y as number) < 0) throw new HttpError(400, `Invalid y: ${JSON.stringify(y)}`)
        if (typeof button !== "string") throw new HttpError(400, `Invalid button: ${JSON.stringify(button)}`)

        await deps.locks.withSlot(id, () => clickSlot(deps, id, x as number, y as number, button))
        return c.json(await getSlot(deps, id))
    })

    app.post("/slot/:id/key", async c => {
        const id = c.req.param("id")
        const {keys} = await checkBody(c, {keys: true})
        if (typeof keys !== "string" || !keys.trim()) throw new HttpError(400, `Invalid keys: ${JSON.stringify(keys)}`)

        await deps.locks.withSlot(id, () => keySlot(deps, id, keys))
        return c.json(await getSlot(deps, id))
    })

    app.post("/slot/:id/resize", async c => {
        const id = c.req.param("id")
        const {width, height} = await checkBody(c, RESIZE)
        const size = checkSlotSize(deps.config.screen!, width, height)

        await deps.locks.withSlot(id, async () => {
            await getSlot(deps, id)
            await resizeSlot(deps, id, size)
        })
        return c.json(await getSlot(deps, id))
    })

    return app
}
