import http, {type IncomingMessage} from "node:http"
import type {Duplex} from "node:stream"
import {refuse} from "../auth/auth-upgrade.ts"
import {OPENCODE_PREFIX} from "./opencode-proxy.ts"

export interface OpencodeUpgradeOptions {
    /** Where opencode listens inside the container. */
    opencodeOrigin: string
    log(message: string): void
}

const headOf = (res: IncomingMessage): string => {
    const lines = [`HTTP/1.1 ${res.statusCode} ${res.statusMessage}`]
    for (let i = 0; i < res.rawHeaders.length; i += 2) lines.push(`${res.rawHeaders[i]}: ${res.rawHeaders[i + 1]}`)
    return `${lines.join("\r\n")}\r\n\r\n`
}

/**
 * The handler of the HTTP server's "upgrade" under /x/opencode/. The WebSocket carries a ticket of opencode's own, which opencode checks.
 */
export const createOpencodeUpgrade = ({opencodeOrigin, log}: OpencodeUpgradeOptions) =>
    (req: IncomingMessage, socket: Duplex, head: Buffer): void => {
        const path = req.url!.slice(OPENCODE_PREFIX.length)
        // The query has the ticket, so the log goes without it.
        const name = `opencode ${path.split("?")[0]}`
        const started = Date.now()

        const upstream = http.request(opencodeOrigin, {path, headers: req.headers})
        // The browser may leave before opencode answers.
        const leave = () => upstream.destroy()
        socket.once("close", leave)
        socket.on("error", leave)

        upstream.on("error", error => {
            if (socket.destroyed) return
            log(`${name} ${error}`)
            refuse(socket, "503 Service Unavailable")
        })

        upstream.on("response", res => {
            res.resume()
            refuse(socket, `${res.statusCode} ${res.statusMessage}`)
        })

        upstream.on("upgrade", (res, opencode, rest) => {
            socket.write(headOf(res))
            socket.write(rest)
            opencode.write(head)
            socket.pipe(opencode)
            opencode.pipe(socket)

            opencode.on("error", () => socket.destroy())
            socket.once("close", () => opencode.destroy())
            opencode.once("close", () => {
                socket.destroy()
                log(`${name} closed ${opencode.bytesRead + opencode.bytesWritten} bytes ${Date.now() - started} ms`)
            })
        })

        upstream.end()
    }
