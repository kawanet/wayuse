import type {WayuseClient} from "wayuse"
import {HttpError} from "../http-error.ts"
import {getSwayOutputs} from "../sway/swaymsg.ts"
import {type HoldRequest, runHold} from "./chrome-hold.ts"
import {checkMaxTime, checkTabName, resolveOpenRequest} from "./chrome-request.ts"
import type {ChromeDeps} from "./chrome-tab.ts"
import {type RequestSocketOptions, createRequestSocket, requestBodyOf} from "./request-socket.ts"

export interface HoldHandlerOptions extends RequestSocketOptions {
    /** The resolved configuration the image was built from. */
    config: WayuseClient.Config
    deps: ChromeDeps
}

const deviceOf = (name: unknown, config: WayuseClient.Config): WayuseClient.ChromeDeviceConfig | undefined => {
    if (name == null) return
    const devices = config.apps.chrome?.devices
    if (typeof name !== "string" || !devices || !Object.hasOwn(devices, name)) throw new HttpError(400, `Unknown device: ${name}`)
    return devices[name]
}

export const holdRequestOf = (text: string, config: WayuseClient.Config, slotIds: string[]): HoldRequest => {
    const body = requestBodyOf(text)
    const request = resolveOpenRequest(body, config, slotIds)
    const device = deviceOf(body.device, config)
    return {
        ...request,
        // A window without a size of its own has the device's, which may be narrower than a screen can be.
        width: request.width ?? device?.width,
        height: request.height ?? device?.height,
        tab: checkTabName(body.tab),
        device,
        maxTime: checkMaxTime(body.maxTime),
    }
}

/**
 * The handler of the HTTP server's "upgrade" at /app/chrome/hold. The first message of the client says what to open.
 */
export const createHoldHandler = ({config, deps, ...options}: HoldHandlerOptions) => createRequestSocket("chrome hold", options, async (ws, text) => {
    const slotIds = (await getSwayOutputs(deps.exec)).map(output => output.name)
    await runHold(ws, deps, holdRequestOf(text, config, slotIds))
})
