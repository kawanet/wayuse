import type {WayuseClient} from "wayuse"
import {webSocketOf} from "../cli-api.ts"
import type {CLIIO} from "../cli-io.ts"
import {onNpxExit} from "../npx-exit.ts"

export interface RequestSocket {
    ws: WebSocket
    /** Resolves as it closes, to the reason if that is a failure. */
    ended: Promise<string | undefined>
    /** Leaves without waiting for the server. */
    leave(): void
}

/** Opens a WebSocket of the server, and sends the request as its first message. */
export const openRequestSocket = (io: CLIIO, client: WayuseClient.Client, path: string, request: object): RequestSocket => {
    let end: (reason?: string) => void
    const ended = new Promise<string | undefined>(resolve => {
        end = resolve
    })

    const url = client.wsUrlOf(path)
    const ws = webSocketOf(io, url)
    ws.binaryType = "arraybuffer"
    let opened = false
    // Node.js's WebSocket tells no status of a refusal. An error after the open has a close event to tell of it.
    ws.addEventListener("error", () => {
        if (!opened) end(`${url} refused the WebSocket`)
    })
    ws.addEventListener("close", ({code, reason}) => end(code === 1000 ? undefined : `${url} closed: ${code} ${reason}`.trimEnd()))
    ws.addEventListener("open", () => {
        opened = true
        ws.send(JSON.stringify(request))
    })

    const leave = () => {
        ws.close()
        end()
    }
    const stop = onNpxExit(io.env, leave)
    void ended.then(stop)
    return {ws, ended, leave}
}
