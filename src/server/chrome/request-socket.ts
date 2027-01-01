import type {IncomingMessage} from "node:http"
import type {Duplex} from "node:stream"
import type {WebSocket} from "ws"
import type {AuthOptions} from "../../jwt/jwt-verify.ts"
import type {AuthTickets} from "../auth/auth-ticket.ts"
import {createWss, refusalOf, refuse} from "../auth/auth-upgrade.ts"
import {HttpError} from "../http-error.ts"
import {paramsOf} from "../utils/check-params.ts"
import {closeReasonOf} from "../utils/close-reason.ts"
import {keepAlive} from "../utils/keep-alive.ts"

export interface RequestSocketOptions {
    auth: AuthOptions
    tickets: AuthTickets
    log(message: string): void
    /** The milliseconds between the pings of each WebSocket. */
    keepAliveMsec?: number
}

/** The first message as JSON, whatever it has. */
export const requestBodyOf = (text: string): Record<string, unknown> => {
    try {
        return paramsOf(JSON.parse(text))
    } catch {
        throw new HttpError(400, "Invalid request")
    }
}

/**
 * A handler of the HTTP server's "upgrade" for a WebSocket whose first message is a request. It closes as run() settles, with the reason of a failure.
 */
export const createRequestSocket = (name: string, {auth, tickets, log, keepAliveMsec}: RequestSocketOptions, run: (ws: WebSocket, text: string) => Promise<void>) => {
    const wss = createWss()

    return (req: IncomingMessage, socket: Duplex, head: Buffer): void => {
        const refusal = refusalOf(req, tickets, auth)
        if (refusal) return refuse(socket, refusal)

        wss.handleUpgrade(req, socket, head, ws => {
            // A frame that breaks the protocol is an error event. Without a listener, it would end the server.
            ws.on("error", error => log(`${name} ${error}`))
            keepAlive(ws, keepAliveMsec)

            ws.once("message", async (data, isBinary) => {
                try {
                    await run(ws, isBinary ? "" : String(data))
                    ws.close(1000)
                } catch (error) {
                    // A request that is wrong is the client's to mend, and the rest is on this side.
                    const wrong = error instanceof HttpError && error.status < 500
                    if (!wrong) log(`${name} ${error}`)
                    ws.close(wrong ? 1008 : 1011, closeReasonOf((error as Error).message))
                }
            })
        })
    }
}
