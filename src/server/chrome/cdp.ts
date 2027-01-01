import {type CDP, createCDP} from "../../api/cdp.ts"
import {HttpError} from "../http-error.ts"

export type {CDP}

/** Resolves Chrome's current browser WebSocket URL from /json/version. */
export const browserUrlOf = async (origin: string, signal?: AbortSignal): Promise<string> => {
    // Chrome is started again by the supervisor, so the client may try again.
    const res = await fetch(`${origin}/json/version`, {signal}).catch(error => {
        throw new HttpError(503, `Chrome is not running: ${error?.cause?.code || error}`)
    })
    if (!res.ok) throw new HttpError(503, `Chrome returned ${res.status}`)

    let version: {webSocketDebuggerUrl?: unknown}
    try {
        version = await res.json() as {webSocketDebuggerUrl?: unknown}
    } catch (error) {
        throw new HttpError(503, `Chrome returned invalid /json/version: ${error}`)
    }
    if (typeof version?.webSocketDebuggerUrl !== "string" || !version.webSocketDebuggerUrl) {
        throw new HttpError(503, "Chrome returned no webSocketDebuggerUrl")
    }
    return version.webSocketDebuggerUrl
}

export const connectCDP = async (origin: string, onClose?: () => void): Promise<CDP> => {
    const ws = new WebSocket(await browserUrlOf(origin))
    await new Promise((resolve, reject) => {
        ws.addEventListener("open", resolve, {once: true})
        ws.addEventListener("error", () => reject(new HttpError(503, "Chrome refused the DevTools connection")), {once: true})
    })

    if (onClose) ws.addEventListener("close", onClose)
    return createCDP(ws)
}

/** Refuses an id that is not a page's, before anything is sent to that target. */
export const checkTarget = async (cdp: CDP, targetId: string): Promise<void> => {
    const {targetInfos} = await cdp.send<{targetInfos: {targetId: string, type: string}[]}>("Target.getTargets")
    if (!targetInfos.some(t => t.targetId === targetId && t.type === "page")) throw new HttpError(404, `Tab not found: ${targetId}`)
}
