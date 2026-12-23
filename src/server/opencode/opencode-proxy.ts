import {type Context, Hono} from "hono"
import {deleteCookie, getCookie, setCookie} from "hono/cookie"
import {randomBytes} from "node:crypto"
import http from "node:http"
import {Readable, pipeline} from "node:stream"
import type {ReadableStream} from "node:stream/web"
import type {ServerDeps} from "../deps.ts"
import {HttpError} from "../http-error.ts"

/** Where opencode is reached. Its UI works under any path, as long as the path is taken off here. */
export const OPENCODE_PREFIX = "/x/opencode"

// The UI loads itself again at once, so a later visit is not taken for that.
const REFUSED_SECONDS = 60

// They are of one connection, and there are two here.
const CONNECTION_HEADERS = ["connection", "keep-alive"]

// A Response of these takes no body.
const NO_BODY = [204, 205, 304]

const responseOf = (res: http.IncomingMessage): Response => {
    const headers = new Headers()
    for (const [name, values] of Object.entries(res.headersDistinct)) {
        if (!CONNECTION_HEADERS.includes(name)) values?.forEach(value => headers.append(name, value))
    }
    const status = res.statusCode!
    if (!NO_BODY.includes(status)) return new Response(Readable.toWeb(res) as BodyInit, {status, headers})
    res.resume()
    return new Response(null, {status, headers})
}

// Not fetch(), which ends an event stream that stays silent for five minutes, and unpacks what opencode has compressed.
const forward = (origin: string, path: string, {method, headers, body, signal}: Request): Promise<Response> => new Promise((resolve, reject) => {
    const sent = Object.fromEntries([...headers].filter(([name]) => !CONNECTION_HEADERS.includes(name)))
    const req = http.request(origin, {path, method, headers: sent, signal}, res => resolve(responseOf(res)))
    req.on("error", (error: NodeJS.ErrnoException) => reject(new HttpError(503, `opencode is not running: ${error.code ?? error}`)))
    if (!body) return req.end()
    pipeline(Readable.fromWeb(body as ReadableStream), req, () => undefined)
})

// Without HTTPS or localhost a browser sends no Sec-Fetch-Mode. It has no service worker there either, whose own requests are what this leaves out.
const isPage = (c: Context, path: string): boolean => path === "/" && c.req.method === "GET" && (c.req.header("sec-fetch-mode") ?? "navigate") === "navigate"

/**
 * Relays /x/opencode/ to opencode, without a token of wayuse: opencode checks its own at each API call.
 */
export const createOpencodeProxy = ({opencodeOrigin}: Pick<ServerDeps, "opencodeOrigin">): Hono => {
    const app = new Hono()

    // Says that opencode has just refused this browser, and holds no secret. The name is random, as other servers may share the origin under paths of their own.
    const refusedCookie = `wayuse_opencode_refused_${randomBytes(4).toString("hex")}`

    // Every address is a relative one, so a prefix a reverse proxy adds is followed.
    app.get(OPENCODE_PREFIX, c => c.redirect(`opencode/${new URL(c.req.url).search}`))

    app.all(`${OPENCODE_PREFIX}/*`, async c => {
        const url = c.req.url.slice(c.req.url.indexOf("/", 8))
        // The route also matches a prefix written with percent signs, which could not be taken off by its length.
        if (!url.startsWith(`${OPENCODE_PREFIX}/`)) return c.notFound()

        const target = url.slice(OPENCODE_PREFIX.length)
        const path = target.split("?")[0]!

        if (getCookie(c, refusedCookie) && isPage(c, path)) {
            deleteCookie(c, refusedCookie, {path: "/"})
            c.header("cache-control", "no-store")
            return c.redirect(`../../console/opencode/${target.slice(path.length)}`)
        }

        const res = await forward(opencodeOrigin, target, c.req.raw)
        if (res.status !== 401 || !path.startsWith("/api/")) return res

        // The UI answers opencode's own 401 with a form for its password. At any other it loads itself again, which leads to the redirect above.
        await res.body?.cancel()
        setCookie(c, refusedCookie, "1", {path: "/", maxAge: REFUSED_SECONDS, httpOnly: true, sameSite: "Lax"})
        return c.json({error: {message: "Not signed in to opencode"}}, 401, {"www-authenticate": "Bearer", "cache-control": "no-store"})
    })

    return app
}
