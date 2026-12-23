// The client the console's pages share: the server beside the page, with the token the browser keeps.

import type {WayuseClient} from "wayuse"
import {createClient} from "../api/api-client.ts"
import {basePathOf, titleOf} from "./console-util.ts"

const JWT_KEY = "wayuse:jwt"

/** The server's root, from where this page is, so a prefix a reverse proxy adds is followed. */
export const BASE = basePathOf(location.pathname)

export const getToken = (): string | undefined => localStorage.getItem(JWT_KEY) ?? undefined

export const setToken = (jwt: string | undefined): void => {
    if (jwt) localStorage.setItem(JWT_KEY, jwt)
    else localStorage.removeItem(JWT_KEY)
}

export const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T

/** Shows the host in the header and in the title. Behind a reverse proxy the address bar names the proxy, and this names the host itself. */
export const showHost = (hostname: string, page: string): void => {
    $("host").textContent = hostname
    document.title = titleOf($("name").textContent ?? "", hostname, page)
}

/** Shows the tabs of what the image has, which its pages have hidden. */
export const showTabs = ({apps, terminal}: WayuseClient.Config): void => {
    $("opencode").hidden = !apps.opencode
    $("terminal").hidden = !Object.keys(terminal?.run ?? {}).length
}

/**
 * A client for a page behind the login: a refused token sends the browser back to the entry, where a new one is given.
 */
export const createConsoleClient = (): WayuseClient.Client => createClient({
    url: location.origin + BASE,
    token: getToken,
    fetch: async (input, init) => {
        const res = await fetch(input, init)
        if (res.status === 401) location.href = `${BASE}console/`
        return res
    },
})
