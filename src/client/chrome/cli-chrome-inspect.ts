import {writeFileSync} from "node:fs"
import {join} from "node:path"
import type {WayuseClient} from "wayuse"
import {bodyNameOf} from "../../api/body-name.ts"
import {isDirectory} from "../../utils/is-directory.ts"
import {pathFrom} from "../../utils/path-from.ts"
import {type CLIIO, EXIT_FAILURE, EXIT_SIGPIPE, UsageError} from "../cli-io.ts"
import {numberOf} from "./cli-chrome-options.ts"
import {messageBlockOf} from "./inspect-lines.ts"
import {openRequestSocket} from "./request-socket.ts"

/** The options of chrome inspect besides --tab. */
export interface InspectValues {
    "max-time"?: string
    "max-count"?: string
    url?: string[]
    header?: string[]
    query?: string[]
    req?: string[]
    res?: string[]
    /** The directory to save the bodies in. */
    dir?: string
}

/**
 * Prints the requests of a tab and their responses as they come. The page goes on as it would without it.
 */
export const runInspect = async (client: WayuseClient.Client, tabIdOf: () => Promise<string>, values: InspectValues, io: CLIIO): Promise<number> => {
    const {url, header, query, req, res, dir} = values
    if (dir != null) {
        if (!req && !res) throw new UsageError("-d saves the bodies that --req and --res choose")
        if (!dir || !isDirectory(pathFrom(io.cwd, dir))) throw new UsageError(`${dir}: no such directory`)
    }
    const maxTime = numberOf(values["max-time"], "--max-time takes milliseconds")
    const maxCount = numberOf(values["max-count"], "--max-count takes a number")
    const request: WayuseClient.ChromeInspectRequest = {tab: await tabIdOf(), url, header, query, req, res, maxTime, maxCount}

    const {ws, ended, leave} = openRequestSocket(io, client, "app/chrome/inspect", request)

    // A pipe tells its error for every write that was on its way, and the first one tells why.
    let broken: Error | undefined
    const fail = (error: Error) => {
        broken ??= error
        leave()
    }
    const write = (block: string, done?: () => void) => void io.stdout.write(block, error => {
        if (error) fail(error)
        done?.()
    })
    io.stdout.on?.("error", fail)

    // The body comes in the message after the one that tells of it, and is printed with it.
    let head: WayuseClient.ChromeInspectMessage | undefined
    const urls = new Map<number, string>()
    ws.addEventListener("message", ({data}) => {
        if (typeof data === "string") {
            head = JSON.parse(data) as WayuseClient.ChromeInspectMessage
            if (head.request) urls.set(head.no, head.request.url)
            if (!head.body) write(messageBlockOf(head))
        } else if (head) {
            const bytes = new Uint8Array(data as ArrayBuffer)
            if (dir == null) return write(messageBlockOf(head, bytes))

            const name = bodyNameOf(head, bytes, urls.get(head.no))
            try {
                // Not in the background, so the file is there once its line is out, and the lines keep their order.
                writeFileSync(join(pathFrom(io.cwd, dir), name), bytes)
            } catch (error) {
                return fail(error as Error)
            }
            write(messageBlockOf(head, bytes, name))
        }
    })

    const reason = await ended
    // The reader may leave until the last line is out.
    if (!broken) await new Promise<void>(resolve => write("", resolve))
    if (!broken) io.stdout.off?.("error", fail)

    // An output closed first, as by `head`, ends it as SIGPIPE ends a command.
    if ((broken as NodeJS.ErrnoException | undefined)?.code === "EPIPE") return EXIT_SIGPIPE
    const message = broken?.message ?? reason
    if (!message) return 0
    io.stderr.write(`${message}\n`)
    return EXIT_FAILURE
}
