import type {WayuseClient} from "wayuse"
import {type CLIIO, EXIT_FAILURE, printJson} from "../cli-io.ts"
import {openRequestSocket} from "./request-socket.ts"

/**
 * Shows the URL, prints its tab, and goes on until the tab closes. The tab closes as the command ends, however it ends.
 */
export const runHold = async (client: WayuseClient.Client, request: WayuseClient.ChromeHoldRequest, io: CLIIO): Promise<number> => {
    const {ws, ended} = openRequestSocket(io, client, "app/chrome/tab/", request)
    ws.addEventListener("message", ({data}) => printJson(io, JSON.parse(String(data))))

    const reason = await ended
    if (!reason) return 0
    io.stderr.write(`${reason}\n`)
    return EXIT_FAILURE
}
