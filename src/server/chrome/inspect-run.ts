import type {WayuseClient} from "wayuse"
import type {WebSocket} from "ws"
import {type Matcher, matcherOf} from "../../utils/wildcard.ts"
import {HttpError} from "../http-error.ts"
import type {CDP} from "./cdp.ts"
import {type Exchange, type ExchangeHandlers, type ExchangeResponse, type HeaderMap, createExchanges} from "./inspect-exchanges.ts"
import {urlMatcherOf} from "./inspect-patterns.ts"
import type {SharedCDP} from "./shared-cdp.ts"
import type {SessionSetup} from "./tab-session.ts"

type InspectRequest = WayuseClient.ChromeInspectRequest
type InspectMessage = WayuseClient.ChromeInspectMessage

/** What a message tells of the body, and the bytes that follow it. */
interface Body {
    body?: boolean
    bytes?: Buffer
}

// Chrome forgets the bodies of a page once the tab leaves it, unless they are kept outside of the page.
const KEEP_BODIES = {enableDurableMessages: true, maxTotalBufferSize: 100_000_000, maxResourceBufferSize: 20_000_000}

const msecOf = (sec: number): number => Math.floor(sec * 1000)

export const contentTypeOf = (headers: HeaderMap): string | undefined => {
    const name = Object.keys(headers).find(name => name.toLowerCase() === "content-type")
    return (name && headers[name]) || undefined
}

/** The media type alone, without its charset. */
export const mediaTypeOf = (contentType = ""): string => contentType.split(";")[0]!.trim()

/** Chrome joins the values of a repeated header with a line break. */
export const headersOf = (headers: HeaderMap, matches: Matcher): [name: string, value: string][] =>
    Object.entries(headers)
        // The names of HTTP/2 such as :path say again what the request does.
        .filter(([name]) => !name.startsWith(":") && matches(name))
        .flatMap(([name, value]) => value.split("\n").map((line): [string, string] => [name, line]))

/** The URL up to its "?", and the parameters asked for. A query often has a token in it, so the rest is only told to be there. */
export const urlOf = (url: string, matches: Matcher): {url: string; query?: [name: string, value: string][]} => {
    const at = url.indexOf("?") + 1
    if (!at || at === url.length) return {url}
    return {url: url.slice(0, at), query: [...new URLSearchParams(url.slice(at - 1))].filter(([name]) => matches(name))}
}

/** Chrome tells the text of the response in its cache for a 304, and that of the 304 is in the head alone. */
export const statusTextOf = ({statusText, headersText}: Pick<ExchangeResponse, "statusText" | "headersText">): string =>
    /^HTTP\/\S+ \d+ ?(.*)/.exec(headersText ?? "")?.[1] ?? statusText

const bodyOf = (body: string, base64Encoded: boolean): Body => {
    const bytes = Buffer.from(body, base64Encoded ? "base64" : "utf8")
    return bytes.length ? {body: true, bytes} : {}
}

const requestBodyOf = async (cdp: CDP, {request, requestId, sessionId}: Exchange): Promise<Body> => {
    const {hasPostData, postDataEntries} = request
    if (!hasPostData) return {}

    // The body that comes with the request is the only one left after a redirect.
    if (postDataEntries?.length && postDataEntries.every(({bytes}) => bytes)) {
        const bytes = Buffer.concat(postDataEntries.map(({bytes}) => Buffer.from(bytes!, "base64")))
        return {body: true, bytes}
    }
    return cdp.send("Network.getRequestPostData", {requestId}, sessionId)
        .then(({postData, base64Encoded}) => bodyOf(postData, base64Encoded), () => ({body: false}))
}

const responseBodyOf = async (cdp: CDP, {requestId, finished}: Exchange): Promise<Body> => {
    const end = await finished
    if (!end) return {}
    return cdp.send("Network.getResponseBody", {requestId}, end.sessionId)
        .then(({body, base64Encoded}) => bodyOf(body, base64Encoded), () => ({body: false}))
}

/** Sends the exchanges that the request chooses, and no more once it has called onFull. */
const createSender = (cdp: CDP, request: InspectRequest, send: (message: InspectMessage, bytes?: Buffer) => void, onFull: () => void): ExchangeHandlers & {counts(): string, flush(): Promise<void>} => {
    const url = urlMatcherOf(request.url ?? ["*"])
    const header = matcherOf(request.header ?? [])
    const query = matcherOf(request.query ?? [])
    const req = matcherOf(request.req ?? [])
    const res = matcherOf(request.res ?? [])

    let left = request.maxCount ?? Infinity
    let seen = 0
    let sent = 0
    const counted = new WeakSet<Exchange>()
    const sendLeft = (message: InspectMessage, bytes?: Buffer) => {
        if (!left) return
        if (message.request) sent++
        send(message, bytes)
    }
    // An exchange may fail after its response, and counts once all the same.
    const count = (exchange: Exchange, message: InspectMessage) => {
        if (!left || message.request || counted.has(exchange)) return
        counted.add(exchange)
        if (!--left) onFull()
    }

    // A body takes a while to come, and the messages of one exchange keep their order all the same.
    const tasks = new Map<Exchange, Promise<void>>()
    const queue = (exchange: Exchange, message: InspectMessage, body?: Promise<Body>, contentType?: string) => {
        const before = tasks.get(exchange)
        if (!before && !body) {
            sendLeft(message)
            return count(exchange, message)
        }

        const task = Promise.all([body, before]).then(([body]) => {
            sendLeft({...message, body: body?.body, contentType: body?.bytes && contentType}, body?.bytes)
            if (tasks.get(exchange) !== task) return
            tasks.delete(exchange)
            count(exchange, message)
        })
        tasks.set(exchange, task)
    }

    return {
        onRequest: (exchange, headers) => {
            const {no, time, request} = exchange
            if (left) seen++
            if (!url(request.url)) return
            const contentType = contentTypeOf(headers)
            const body = req(mediaTypeOf(contentType)) ? requestBodyOf(cdp, exchange) : undefined
            queue(exchange, {time: msecOf(time), no, request: {method: request.method, ...urlOf(request.url, query), headers: headersOf(headers, header)}}, body, contentType)
        },
        onResponse: (exchange, response) => {
            if (!url(exchange.request.url)) return
            const {time, status, protocol, headers, cached} = response
            const contentType = contentTypeOf(headers)
            const body = res(mediaTypeOf(contentType)) ? responseBodyOf(cdp, exchange) : undefined
            queue(exchange, {
                time: msecOf(time),
                no: exchange.no,
                response: {status, statusText: statusTextOf(response), protocol, headers: headersOf(headers, header), cached: cached || undefined},
            }, body, contentType)
        },
        onFailure: (exchange, time, failure) => {
            if (url(exchange.request.url)) queue(exchange, {time: msecOf(time), no: exchange.no, failure})
        },
        // Tells a pattern that chose nothing from a page that sent nothing.
        counts: () => `${sent}/${seen} requests`,
        flush: async () => void await Promise.all(tasks.values()),
    }
}

// One for every inspect, as the first to turn it off would end it for the others.
const NETWORK: SessionSetup = {
    enable: (cdp, sessionId) => [cdp.send("Network.enable", KEEP_BODIES, sessionId)],
    disable: (cdp, sessionId) => cdp.send("Network.disable", {}, sessionId),
}

/**
 * Sends the requests of a tab and their responses as they come, until there are enough, the time is up, the tab closes or the client leaves.
 * The last message tells which.
 */
export const runInspect = async (ws: WebSocket, request: InspectRequest & {maxTime: number}, chrome: SharedCDP): Promise<void> => {
    let end: (reason?: string | Error) => void
    const ended = new Promise<string | Error | undefined>(resolve => {
        end = resolve
    })
    ws.once("close", () => end())

    // The bytes go right after the message that tells of them, so they need no number of their own.
    const send = (message: InspectMessage, bytes?: Buffer) => {
        ws.send(JSON.stringify(message))
        if (bytes) ws.send(bytes)
    }

    const targetId = request.tab
    const tab = await chrome.attach(targetId, () => end(new HttpError(503, "Chrome closed the connection")))
    let timer: NodeJS.Timeout | undefined
    try {
        const sender = createSender(tab, request, send, () => end(`max-count ${request.maxCount}`))
        const exchanges = createExchanges(sender)
        const stops = exchanges.names.map(name => tab.on(`Network.${name}`, (params, sessionId) => exchanges.event(name, params, sessionId)))

        tab.on("Target.detachedFromTarget", ({sessionId}) => sessionId === tab.sessionId && end("detachedFromTarget"))
        const {targetInfo} = await tab.send<{targetInfo: {url: string}}>("Target.getTargetInfo", {targetId})
        await tab.setUp(NETWORK)

        // Whoever waits for this message may go on to open a page or to click. A fragment often has a token in it, and no request has one.
        send({time: Date.now(), no: 0, start: urlOf(targetInfo.url.replace(/#.*$/s, ""), matcherOf(request.query ?? []))})
        timer = setTimeout(() => end(`max-time ${request.maxTime}`), request.maxTime)

        const reason = await ended
        for (const stop of stops) stop()
        if (ws.readyState === ws.OPEN) {
            exchanges.end()
            await sender.flush()
            if (typeof reason === "string") send({time: Date.now(), no: 0, end: {reason: `${reason}, ${sender.counts()}`}})
        }
        if (reason instanceof Error) throw reason
    } finally {
        clearTimeout(timer)
        tab.close()
    }
}
