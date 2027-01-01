import type {WayuseClient} from "wayuse"
import {HttpError} from "../http-error.ts"
import {runHold} from "./chrome-hold.ts"
import {checkMaxTime, resolveOpenRequest} from "./chrome-request.ts"
import type {ChromeDeps} from "./chrome-tab.ts"
import {type RequestSocketOptions, createRequestSocket, requestBodyOf} from "./request-socket.ts"

export interface HoldHandlerOptions extends RequestSocketOptions {
    /** The resolved configuration the image was built from. */
    config: WayuseClient.Config
    deps: ChromeDeps
}

/**
 * The handler of the HTTP server's "upgrade" at /app/chrome/hold. The first message of the client says what to open.
 */
export const createHoldHandler = ({config, deps, ...options}: HoldHandlerOptions) => createRequestSocket("chrome hold", options, async (ws, text) => {
    const body = requestBodyOf(text)
    if (body.wait != null) throw new HttpError(400, "wait is for POST /app/chrome/tab/ alone")
    await runHold(ws, deps, resolveOpenRequest(body, config), checkMaxTime(body.maxTime))
})
