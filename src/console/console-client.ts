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

let copyTimer: number | undefined

/** Copies the text of a field to the clipboard, and says so on the button for a moment. */
export const copyField = async (field: HTMLTextAreaElement, button: HTMLElement): Promise<void> => {
    try {
        await navigator.clipboard.writeText(field.value)
    } catch {
        // navigator.clipboard is there only over https or on localhost.
        field.select()
        const copied = document.execCommand("copy")
        button.focus({preventScroll: true})
        if (!copied) return
    }
    clearTimeout(copyTimer)
    const icon = button.querySelector("svg")
    if (icon) {
        button.classList.add("is-copied")
        copyTimer = window.setTimeout(() => button.classList.remove("is-copied"), 1200)
    } else {
        button.dataset.label ??= button.textContent
        button.textContent = "✓ Copied"
        copyTimer = window.setTimeout(() => button.textContent = button.dataset.label!, 1200)
    }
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
