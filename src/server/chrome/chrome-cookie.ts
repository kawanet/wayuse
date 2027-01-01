import type {WayuseClient} from "wayuse"
import {HttpError} from "../http-error.ts"
import {isoDateOf} from "../utils/iso-date.ts"
import type {TabSession} from "./tab-session.ts"

type Cookie = WayuseClient.ChromeCookie

/** What is read here of CDP's Network.Cookie. */
export interface CdpCookie {
    name: string
    value: string
    domain: string
    path: string
    expires: number
    session: boolean
    httpOnly: boolean
    secure: boolean
    sameSite?: string
    partitionKey?: object
}

// CDP counts in seconds.
export const cookieOf = ({name, domain, path, expires, session, httpOnly, secure, sameSite}: CdpCookie): Cookie =>
    ({name, domain, path, expires: session ? undefined : isoDateOf(expires * 1000), httpOnly, secure, sameSite})

// The cookies Chrome sends to the tab's own URL. Those of a frame of another site stay out, so a clear leaves its sign-in.
const cookiesOf = async (tab: TabSession): Promise<CdpCookie[]> => {
    const {targetInfo} = await tab.send("Target.getTargetInfo", {targetId: tab.targetId})
    const {cookies} = await tab.send("Network.getCookies", {urls: [targetInfo.url]}, tab.sessionId)
    return cookies
}

// A name is not one cookie: a domain and each of its hosts may have their own.
const named = (cookies: CdpCookie[], name: string): CdpCookie[] => {
    const found = cookies.filter(cookie => cookie.name === name)
    if (!found.length) throw new HttpError(404, `Cookie not found: ${name}`)
    return found
}

export const getChromeCookies = async (tab: TabSession): Promise<Cookie[]> => (await cookiesOf(tab)).map(cookieOf)

export const getChromeCookie = async (tab: TabSession, name: string): Promise<WayuseClient.ChromeCookieWithValue[]> =>
    named(await cookiesOf(tab), name).map(cookie => ({...cookieOf(cookie), value: cookie.value}))

/** Deletes the cookies of the name, or without one every cookie of the tab's page, and resolves to what they were. */
export const deleteChromeCookies = async (tab: TabSession, name?: string): Promise<Cookie[]> => {
    const cookies = await cookiesOf(tab)
    const found = name == null ? cookies : named(cookies, name)
    for (const {name, domain, path, partitionKey} of found) {
        // Each is named by all that tells it apart: without its partitionKey, a partitioned cookie stays.
        await tab.send("Network.deleteCookies", {name, domain, path, partitionKey}, tab.sessionId)
    }
    return found.map(cookieOf)
}
