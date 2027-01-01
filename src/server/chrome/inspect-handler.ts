import type {WayuseClient} from "wayuse"
import {checkInteger} from "../utils/check-integer.ts"
import {type RulesOf, checkParams} from "../utils/check-params.ts"
import {checkMaxTime} from "./chrome-request.ts"
import {checkPatterns} from "./inspect-patterns.ts"
import {runInspect} from "./inspect-run.ts"
import type {OpenedTabs} from "./opened-tabs.ts"
import {type RequestSocketOptions, createRequestSocket, requestBodyOf} from "./request-socket.ts"
import type {SharedCDP} from "./shared-cdp.ts"

type InspectRequest = WayuseClient.ChromeInspectRequest

export interface InspectHandlerOptions extends RequestSocketOptions {
    chrome: SharedCDP
    opened: OpenedTabs
}

const INSPECT = {
    tab: true,
    url: false,
    header: false,
    query: false,
    req: false,
    res: false,
    maxTime: false,
    maxCount: false,
} as const satisfies RulesOf<InspectRequest>

// As long as the other commands of Chrome wait, so that one left alone comes to its end too.
const TIME_DEFAULT_MSEC = 10000

export const requestOf = (text: string, opened: OpenedTabs): InspectRequest & {maxTime: number} => {
    const {tab, url, header, query, req, res, maxTime, maxCount} = checkParams(requestBodyOf(text), INSPECT)
    return {
        tab: opened.idOf(String(tab)),
        url: checkPatterns("url", url),
        header: checkPatterns("header", header),
        query: checkPatterns("query", query),
        req: checkPatterns("req", req),
        res: checkPatterns("res", res),
        maxTime: checkMaxTime(maxTime) ?? TIME_DEFAULT_MSEC,
        maxCount: maxCount == null ? undefined : checkInteger("maxCount", maxCount, 1, Number.MAX_SAFE_INTEGER),
    }
}

/**
 * The handler of the HTTP server's "upgrade" at /app/chrome/inspect. The first message of the client says what to send.
 */
export const createInspectHandler = ({chrome, opened, ...options}: InspectHandlerOptions) =>
    createRequestSocket("chrome inspect", options, (ws, text) => runInspect(ws, requestOf(text, opened), chrome))
