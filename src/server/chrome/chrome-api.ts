import {type Context, Hono} from "hono"
import type {WayuseClient} from "wayuse"
import type {ServerDeps} from "../deps.ts"
import {HttpError} from "../http-error.ts"
import {type RulesOf, checkBody, checkParams} from "../utils/check-params.ts"
import {captureChromeHtml, captureChromeTab} from "./chrome-capture.ts"
import {closeChromeTab} from "./chrome-close.ts"
import {deleteChromeCookies, getChromeCookie, getChromeCookies} from "./chrome-cookie.ts"
import {evaluateChromeTab} from "./chrome-evaluate.ts"
import {clickChromeTab} from "./chrome-input.ts"
import {checkWait, resolveClickRequest, resolveOpenRequest} from "./chrome-request.ts"
import {showChromeTab} from "./chrome-show.ts"
import {findChromeTab, getChromeTabs} from "./chrome-tab.ts"
import {waitForLoad, withLoad} from "./chrome-wait.ts"
import {checkSelector} from "./selector.ts"
import type {TabSession} from "./tab-session.ts"
import {checkHeight} from "./viewport.ts"

const OPEN = {
    url: true,
    slot: false,
    context: false,
    tab: false,
    device: false,
    replace: false,
    width: false,
    height: false,
    wait: false,
} as const satisfies RulesOf<WayuseClient.ChromeOpenRequest>

const SHOW = {wait: false} as const satisfies RulesOf<WayuseClient.ChromeWaitOptions>

const CAPTURE = {
    height: false,
    selector: false,
    wait: false,
} as const satisfies RulesOf<WayuseClient.ChromeCaptureOptions>

const HTML = {selector: false, wait: false} as const satisfies RulesOf<WayuseClient.ChromeHtmlOptions>

// x and y, or selector: which of them is there is looked at with their values.
const CLICK = {
    x: false,
    y: false,
    selector: false,
    button: false,
    wait: false,
} as const satisfies RulesOf<WayuseClient.ChromeClickOptions & Partial<WayuseClient.ChromeClickPoint & WayuseClient.ChromeClickElement>>

/**
 * The routes of /app/chrome/, mounted only in an image that has Chrome.
 */
export const createChromeApp = (deps: ServerDeps): Hono => {
    const app = new Hono()
    const {chrome, opened, log} = deps

    app.get("/app/chrome/tab/", async c => {
        checkParams(c.req.query(), {})
        return c.json({data: await getChromeTabs(deps)} satisfies WayuseClient.ChromeTabList)
    })

    app.post("/app/chrome/tab/", async c => {
        const request = resolveOpenRequest(await checkBody(c, OPEN), deps.config)
        return c.json(await findChromeTab(deps, await showChromeTab(deps, request)))
    })

    // What only reads the tab waits for the load it has, and then reads.
    const settled = async (param: string, wait: string[] | undefined): Promise<string> => {
        const id = opened.idOf(param)
        await waitForLoad(chrome, id, checkWait(wait))
        return id
    }

    app.get("/app/chrome/tab/:id", async c => {
        checkParams(c.req.query(), SHOW)
        return c.json(await findChromeTab(deps, await settled(c.req.param("id"), c.req.queries("wait"))))
    })

    app.delete("/app/chrome/tab/:id", async c => {
        checkParams(c.req.query(), {})
        return c.json(await closeChromeTab(deps, opened.idOf(c.req.param("id"))))
    })

    app.get("/app/chrome/tab/:id/capture.jpg", async c => {
        const {height, selector} = checkParams(c.req.query(), CAPTURE)
        const area = {height: checkHeight(height), selector: checkSelector(selector)}
        if (area.height && area.selector) throw new HttpError(400, "Specify height or selector, not both")
        const jpeg = await captureChromeTab(deps, await settled(c.req.param("id"), c.req.queries("wait")), area)
        return c.body(new Uint8Array(jpeg), 200, {"content-type": "image/jpeg", "cache-control": "no-store"})
    })

    app.get("/app/chrome/tab/:id/capture.html", async c => {
        const selector = checkSelector(checkParams(c.req.query(), HTML).selector)
        const html = await captureChromeHtml(deps, await settled(c.req.param("id"), c.req.queries("wait")), selector)
        // Another site's HTML served from this origin: sandboxed, it runs no script and reads no storage when opened in a browser.
        return c.body(html, 200, {"content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": "sandbox"})
    })

    // A cookie's value signs a user in, so no answer about cookies may stay in a cache.
    const cookies = async (c: Context, id: string, run: (tab: TabSession) => Promise<WayuseClient.ChromeCookie[]>) => {
        checkParams(c.req.query(), {})
        const targetId = opened.idOf(id)
        const data = await chrome.withSession(targetId, run)
        if (c.req.method === "DELETE") log(`${targetId} cookie delete ${data.length}`)
        return c.json({data} satisfies WayuseClient.ChromeCookieList, 200, {"cache-control": "no-store"})
    }

    app.get("/app/chrome/tab/:id/cookie/", c => cookies(c, c.req.param("id"), getChromeCookies))

    app.delete("/app/chrome/tab/:id/cookie/", c => cookies(c, c.req.param("id"), tab => deleteChromeCookies(tab)))

    app.get("/app/chrome/tab/:id/cookie/:name", c => cookies(c, c.req.param("id"), tab => getChromeCookie(tab, c.req.param("name"))))

    app.delete("/app/chrome/tab/:id/cookie/:name", c => cookies(c, c.req.param("id"), tab => deleteChromeCookies(tab, c.req.param("name"))))

    // click and evaluate touch nothing of sway, so they wait in no queue: the order on one tab is the caller's to keep.
    app.post("/app/chrome/tab/:id/click", async c => {
        const id = opened.idOf(c.req.param("id"))
        const request = resolveClickRequest(await checkBody(c, CLICK))
        await withLoad(chrome, id, request.wait, () => clickChromeTab(chrome, id, request))
        const {at, button} = request
        log(`${id} click ${typeof at === "string" ? at : `${at.x} ${at.y}`} ${button}`)
        return c.json(await findChromeTab(deps, id))
    })

    app.post("/app/chrome/tab/:id/evaluate", async c => {
        const id = opened.idOf(c.req.param("id"))
        const {expression, wait} = await checkBody(c, {expression: true, wait: false})
        if (typeof expression !== "string" || !expression.trim()) throw new HttpError(400, `Invalid expression: ${JSON.stringify(expression)}`)
        const result = await withLoad(chrome, id, checkWait(wait), () => evaluateChromeTab(chrome, id, expression))
        log(`${id} evaluate ${expression.length} chars ${result.type}`)
        return c.json({result} satisfies WayuseClient.ChromeEvaluateResponse)
    })

    // No route takes an empty id, and "Not Found" would not tell what is missing. It matches the list too, so it comes last.
    app.all("/app/chrome/tab//*", () => {
        throw new HttpError(400, "Invalid tab: (empty)")
    })

    return app
}
