import type {WayuseClient} from "wayuse"
import {numberOf} from "./cli-chrome-options.ts"
import {type CLIIO, EXIT_FAILURE, UsageError, printJson} from "./cli-io.ts"
import {openRequestSocket} from "./request-socket.ts"

/** The options of chrome open that --hold-window alone takes. What they set ends with the command. */
export interface HoldValues {
    tab?: string
    viewport?: string
    "user-agent"?: string
    "max-time"?: string
}

const viewportOf = (viewport: string | undefined): WayuseClient.ChromeViewport | undefined => {
    if (viewport == null) return
    const [, width, height, scale] = /^(\d+)x(\d+)(?:x(\d+(?:\.\d+)?))?$/.exec(viewport) ?? []
    if (!width || !height) throw new UsageError(`--viewport takes <width>x<height>[x<scale>]: ${viewport}`)
    return {width: Number(width), height: Number(height), scale: scale == null ? undefined : Number(scale)}
}

/** Refuses the options that would have no effect once the command has ended. */
export const checkNotHeld = (values: HoldValues): void => {
    const names = ["tab", "viewport", "user-agent", "max-time"] as const
    const name = names.find(name => values[name] != null)
    if (name) throw new UsageError(`chrome open takes --${name} with --hold-window alone`)
}

/**
 * Opens a window, prints its tab, and goes on until the window closes. The window closes as the command ends, however it ends.
 */
export const runHold = async (client: WayuseClient.Client, open: WayuseClient.ChromeWindowRequest, values: HoldValues, io: CLIIO): Promise<number> => {
    const request: WayuseClient.ChromeHoldRequest = {
        ...open,
        tab: values.tab,
        viewport: viewportOf(values.viewport),
        userAgent: values["user-agent"],
        maxTime: numberOf(values["max-time"], "--max-time takes milliseconds"),
    }
    const {ws, ended} = openRequestSocket(io, client, "app/chrome/hold", request)
    ws.addEventListener("message", ({data}) => printJson(io, JSON.parse(String(data))))

    const reason = await ended
    if (!reason) return 0
    io.stderr.write(`${reason}\n`)
    return EXIT_FAILURE
}
