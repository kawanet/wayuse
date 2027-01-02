// What chrome inspect prints of a request and its response, as text.

import type {WayuseClient} from "wayuse"
import {isText} from "../../api/is-text.ts"

type InspectMessage = WayuseClient.ChromeInspectMessage

/** The URL ends at its "?", and the line tells whether a query comes after it. */
export const requestLineOf = (method: string, {url, query}: NonNullable<InspectMessage["start"]>): string => `${method} ${url}${query ? "..." : ""}`

/** The first line of a response as curl -v has it: HTTP/1.1 200 OK, or HTTP/2 200. */
export const statusLineOf = ({status, statusText, protocol, cached}: NonNullable<InspectMessage["response"]>): string => {
    // Chrome calls them http/1.1, h2 and h3.
    const version = protocol?.toUpperCase().replace(/^H(?=\d)/, "HTTP/")
    return ["<", version, status, statusText, cached && "(cache)"].filter(Boolean).join(" ")
}

/** The lines of one event. The digits are fixed, so the columns stay in place. */
export const blockOf = (time: number, no: number, lines: string[]): string => {
    const head = `${new Date(time).toISOString()} ${String(no).padStart(4, "0")}`
    // A page chooses what is in them, and a control character could act on the terminal.
    return lines.map(line => `${head} ${line.replace(/[\0-\x1f\x7f-\x9f]/g, encodeURIComponent)}\n`).join("")
}

/** A body as it is, on lines of its own. Binary data would garble the terminal, so only its size is told. */
export const bodyBlockOf = (time: number, no: number, mark: "<" | ">", bytes: Uint8Array | undefined): string => {
    if (!bytes) return blockOf(time, no, [`${mark} (no body)`])
    if (!isText(bytes)) return blockOf(time, no, [`${mark} (binary ${bytes.length} bytes)`])
    const text = Buffer.from(bytes).toString()
    return !text || text.endsWith("\n") ? text : `${text}\n`
}

/** What a message is printed as, with the bytes of its body, or with the name of the file they are saved as. */
export const messageBlockOf = ({time, no, start, end, request, response, failure, body}: InspectMessage, bytes?: Uint8Array, saved?: string): string => {
    const mark = request ? ">" : "<"
    const lines: string[] = []
    if (start) lines.push(requestLineOf("(start)", start))
    if (end) lines.push(`(end) ${end.reason}`)
    if (request) lines.push(requestLineOf(request.method, request))
    for (const [name, value] of request?.query ?? []) lines.push(`? ${name}=${value}`)
    if (response) lines.push(statusLineOf(response))
    for (const [name, value] of (request ?? response)?.headers ?? []) lines.push(`${mark} ${name}: ${value}`)
    if (failure) lines.push(`< ${failure}`)
    if (saved) lines.push(`${mark} (saved ${saved})`)
    const block = blockOf(time, no, lines)
    return body == null || saved ? block : block + bodyBlockOf(time, no, mark, bytes)
}
