import {type Context, Hono} from "hono"
import type {WayuseClient} from "wayuse"
import type {ServerDeps} from "../deps.ts"
import {HttpError} from "../http-error.ts"
import {getSwayOutputs} from "../sway/swaymsg.ts"
import {type CDP, withCDP} from "./cdp.ts"
import {captureChromeHtml, captureChromeTab} from "./chrome-capture.ts"
import {closeChromeTab} from "./chrome-close.ts"
import {deleteChromeCookies, getChromeCookie, getChromeCookies} from "./chrome-cookie.ts"
import {evaluateChromeTab} from "./chrome-evaluate.ts"
import {clickChromeTab} from "./chrome-input.ts"
import {type OpenMode, openChromeTab} from "./chrome-open.ts"
import {checkNoSize, checkWait, resolveClickRequest, resolveOpenRequest} from "./chrome-request.ts"
import {findChromeTab, getChromeTabs} from "./chrome-tab.ts"
import {waitForLoad, withLoad} from "./chrome-wait.ts"
import {checkSelector} from "./selector.ts"
import {checkHeight} from "./viewport.ts"

// A body that is not JSON is checked as an empty one, which names what is missing.
const bodyOf = (c: Context): Promise<unknown> => c.req.json().catch(() => undefined)

/**
 * The routes of /app/chrome/, mounted only in an image that has Chrome.
 */
export const createChromeApp = (deps: ServerDeps): Hono => {
    const app = new Hono()
    const {cdpOrigin, exec, names, log} = deps

    const open = (mode: OpenMode) => async (c: Context) => {
        const slotIds = (await getSwayOutputs(exec)).map(output => output.name)
        const body = await bodyOf(c)
        if (mode === "replace") checkNoSize(body)
        const request = resolveOpenRequest(body, deps.config, slotIds)
        return c.json(await findChromeTab(deps, await openChromeTab(deps, request, mode)))
    }

    app.get("/app/chrome/tab/", async c => c.json({data: await getChromeTabs(deps)} satisfies WayuseClient.ChromeTabList))

    app.put("/app/chrome/tab/", open("replace"))

    app.post("/app/chrome/tab/", open("add"))

    // What only reads the tab waits for the load it has, and then reads.
    const settled = async (param: string, wait: string[] | undefined): Promise<string> => {
        const id = names.idOf(param)
        await waitForLoad(cdpOrigin, id, checkWait(wait))
        return id
    }

    app.get("/app/chrome/tab/:id", async c => c.json(await findChromeTab(deps, await settled(c.req.param("id"), c.req.queries("wait")))))

    app.delete("/app/chrome/tab/:id", async c => {
        return c.json(await closeChromeTab(deps, names.idOf(c.req.param("id"))))
    })

    app.get("/app/chrome/tab/:id/capture.jpg", async c => {
        const area = {height: checkHeight(c.req.query("height")), selector: checkSelector(c.req.query("selector"))}
        if (area.height && area.selector) throw new HttpError(400, "Specify height or selector, not both")
        const jpeg = await captureChromeTab(deps, await settled(c.req.param("id"), c.req.queries("wait")), area)
        return c.body(new Uint8Array(jpeg), 200, {"content-type": "image/jpeg", "cache-control": "no-store"})
    })

    app.get("/app/chrome/tab/:id/capture.html", async c => {
        const selector = checkSelector(c.req.query("selector"))
        const html = await captureChromeHtml(cdpOrigin, await settled(c.req.param("id"), c.req.queries("wait")), selector)
        // Another site's HTML served from this origin: sandboxed, it runs no script and reads no storage when opened in a browser.
        return c.body(html, 200, {"content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": "sandbox"})
    })

    // A cookie's value signs a user in, so no answer about cookies may stay in a cache.
    const cookies = async (c: Context, id: string, run: (cdp: CDP, id: string) => Promise<WayuseClient.ChromeCookie[]>) => {
        const tab = names.idOf(id)
        const data = await withCDP(cdpOrigin, cdp => run(cdp, tab))
        if (c.req.method === "DELETE") log(`${tab} cookie delete ${data.length}`)
        return c.json({data} satisfies WayuseClient.ChromeCookieList, 200, {"cache-control": "no-store"})
    }

    app.get("/app/chrome/tab/:id/cookie/", c => cookies(c, c.req.param("id"), getChromeCookies))

    app.delete("/app/chrome/tab/:id/cookie/", c => cookies(c, c.req.param("id"), (cdp, id) => deleteChromeCookies(cdp, id)))

    app.get("/app/chrome/tab/:id/cookie/:name", c => cookies(c, c.req.param("id"), (cdp, id) => getChromeCookie(cdp, id, c.req.param("name"))))

    app.delete("/app/chrome/tab/:id/cookie/:name", c => cookies(c, c.req.param("id"), (cdp, id) => deleteChromeCookies(cdp, id, c.req.param("name"))))

    // click and evaluate touch nothing of sway, so they wait in no queue: the order on one tab is the caller's to keep.
    app.post("/app/chrome/tab/:id/click", async c => {
        const id = names.idOf(c.req.param("id"))
        const request = resolveClickRequest(await bodyOf(c))
        await withLoad(cdpOrigin, id, request.wait, () => clickChromeTab(cdpOrigin, id, request))
        const {at, button} = request
        log(`${id} click ${typeof at === "string" ? at : `${at.x} ${at.y}`} ${button}`)
        return c.json(await findChromeTab(deps, id))
    })

    app.post("/app/chrome/tab/:id/evaluate", async c => {
        const id = names.idOf(c.req.param("id"))
        const {expression, wait} = ((await bodyOf(c)) ?? {}) as {expression?: unknown, wait?: unknown}
        if (typeof expression !== "string" || !expression.trim()) throw new HttpError(400, `Invalid expression: ${JSON.stringify(expression)}`)
        const result = await withLoad(cdpOrigin, id, checkWait(wait), () => evaluateChromeTab(cdpOrigin, id, expression))
        log(`${id} evaluate ${expression.length} chars ${result.type}`)
        return c.json({result} satisfies WayuseClient.ChromeEvaluateResponse)
    })

    // No route takes an empty id, and "Not Found" would not tell what is missing. It matches the list too, so it comes last.
    app.all("/app/chrome/tab//*", () => {
        throw new HttpError(400, "Invalid tab: (empty)")
    })

    return app
}
