// The client of @wayuse/server that the CLI and the console share: web standards alone, no node: import.

import type * as declared from "wayuse"
import type {WayuseClient} from "wayuse"
import {isCookieName} from "./cookie-name.ts"

export class ApiError extends Error implements declared.ApiError {
    status: number

    constructor(status: number, message: string) {
        super(message)
        this.status = status
    }
}

// The server words its refusals as {error: {message}}; a proxy in between may answer with anything.
const messageOf = async (res: Response): Promise<string> => {
    const text = await res.text()
    try {
        const message = (JSON.parse(text) as {error?: {message?: unknown}}).error?.message
        if (typeof message === "string") return message
    } catch {
        // not JSON
    }
    return text || res.statusText
}

// A path the caller gives, which names a route of this server and nothing else: no scheme, no host, no prefix of its own, no "..".
const WS_PATH = /^[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*$/

export const createClient: typeof declared.createClient = ({url, token, fetch: fetchFn = fetch}) => {
    // Paths below are relative, so a prefix a reverse proxy adds ahead of the routes stays in the URL.
    const base = url.endsWith("/") ? url : `${url}/`

    const raw = async (path: string, init: RequestInit = {}): Promise<Response> => {
        const jwt = typeof token === "function" ? await token() : token
        const headers = {...init.headers, ...(jwt ? {authorization: `Bearer ${jwt}`} : {})}
        return fetchFn(new URL(path, base), {...init, headers})
    }

    const request = async (path: string, init?: RequestInit): Promise<Response> => {
        const res = await raw(path, init)
        if (!res.ok) throw new ApiError(res.status, await messageOf(res))
        return res
    }

    const json = async <T>(path: string, method = "GET", body?: unknown): Promise<T> => {
        const init = body == null ? {method} : {method, body: JSON.stringify(body), headers: {"content-type": "application/json"}}
        return (await request(path, init)).json() as Promise<T>
    }

    const slotPath = (id: string): string => `slot/${encodeURIComponent(id)}`
    const tabPath = (id: string): string => `app/chrome/tab/${encodeURIComponent(id)}`
    const cookiesPath = (id: string): string => `${tabPath(id)}/cookie/`
    const cookiePath = (id: string, name: string): string => {
        if (!isCookieName(name)) throw new ApiError(400, `Invalid cookie name: ${JSON.stringify(name)}`)
        return cookiesPath(id) + encodeURIComponent(name)
    }
    const queryOf = (options: object = {}): string => {
        const query = new URLSearchParams(Object.entries(options).flatMap(([name, value]) => [value].flat().filter(v => v != null).map(v => [name, String(v)])))
        return query.size ? `?${query}` : ""
    }

    return {
        fetch: raw,

        getMe: async () => (await json<{me: WayuseClient.JwtClaims}>("auth/me")).me,
        getConfig: () => json("wayuse/config"),
        getSlots: async () => (await json<WayuseClient.SlotList>("slot/")).data,
        getSlot: id => json(slotPath(id)),
        captureSlot: async id => new Uint8Array(await (await request(`${slotPath(id)}/capture.png`)).arrayBuffer()),
        clearSlot: id => json(slotPath(id), "DELETE"),
        clickSlot: (id, request) => json(`${slotPath(id)}/click`, "POST", request),
        keySlot: (id, keys) => json(`${slotPath(id)}/key`, "POST", {keys}),
        resizeSlot: (id, request) => json(`${slotPath(id)}/resize`, "POST", request),

        createAuthTicket: () => json("auth/ticket", "POST"),

        wsUrlOf: path => {
            // Said as the server says a refusal, so the one line the CLI and the console already print for one covers it.
            if (!WS_PATH.test(path)) throw new ApiError(400, `Invalid path: ${path}`)
            const url = new URL(path, base)
            url.protocol = url.protocol === "https:" ? "wss:" : "ws:"
            return url.href
        },

        getClipboard: async () => (await json<WayuseClient.Clipboard>("clipboard")).text,
        setClipboard: async text => (await json<WayuseClient.Clipboard>("clipboard", "PUT", {text})).text,
        addSshKey: key => json<WayuseClient.SshKey>("ssh/authorized_keys", "POST", {key}),
        getStatus: () => json("wayuse/status"),

        getChromeTabs: async () => (await json<WayuseClient.ChromeTabList>("app/chrome/tab/")).data,
        getChromeTab: (id, options) => json(tabPath(id) + queryOf(options)),
        openChromeTab: request => json("app/chrome/tab/", "PUT", request),
        addChromeTab: request => json("app/chrome/tab/", "POST", request),
        closeChromeTab: id => json(tabPath(id), "DELETE"),
        captureChromeTab: async (id, options) => new Uint8Array(await (await request(`${tabPath(id)}/capture.jpg${queryOf(options)}`)).arrayBuffer()),
        captureChromeHtml: async (id, options) => (await request(`${tabPath(id)}/capture.html${queryOf(options)}`)).text(),
        clickChromeTab: (id, request) => json(`${tabPath(id)}/click`, "POST", request),
        evaluateChromeTab: async (id, expression, options) => (await json<WayuseClient.ChromeEvaluateResponse>(`${tabPath(id)}/evaluate`, "POST", {expression, wait: options?.wait})).result,
        getChromeCookies: async id => (await json<WayuseClient.ChromeCookieList>(cookiesPath(id))).data,
        getChromeCookie: async (id, name) => (await json<{data: WayuseClient.ChromeCookieWithValue[]}>(cookiePath(id, name))).data,
        deleteChromeCookie: async (id, name) => (await json<WayuseClient.ChromeCookieList>(cookiePath(id, name), "DELETE")).data,
        clearChromeCookies: async id => (await json<WayuseClient.ChromeCookieList>(cookiesPath(id), "DELETE")).data,

        pairOpencode: () => json("app/opencode/pair", "POST"),

        getVscodeToken: () => json("app/vscode/token"),
    }
}
