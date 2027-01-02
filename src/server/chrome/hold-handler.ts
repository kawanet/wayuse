import type {WayuseClient} from "wayuse"
import {type RulesOf, checkParams} from "../utils/check-params.ts"
import {runHold} from "./chrome-hold.ts"
import {OPEN_PARAMS, checkMaxTime, resolveOpenRequest} from "./chrome-request.ts"
import type {ChromeDeps} from "./chrome-tab.ts"
import {type RequestSocketOptions, createRequestSocket, requestBodyOf} from "./request-socket.ts"

const HOLD = {...OPEN_PARAMS, maxTime: false} as const satisfies RulesOf<WayuseClient.ChromeHoldRequest>

export interface HoldHandlerOptions extends RequestSocketOptions {
    /** The resolved configuration the image was built from. */
    config: WayuseClient.Config
    deps: ChromeDeps
}

/**
 * The handler of the HTTP server's "upgrade" at /app/chrome/hold. The first message of the client says what to open.
 */
export const createHoldHandler = ({config, deps, ...options}: HoldHandlerOptions) => createRequestSocket("chrome hold", options, async (ws, text) => {
    const body = checkParams(requestBodyOf(text), HOLD)
    await runHold(ws, deps, resolveOpenRequest(body, config), checkMaxTime(body.maxTime))
})
