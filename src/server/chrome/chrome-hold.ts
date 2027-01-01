import type {WayuseClient} from "wayuse"
import type {WebSocket} from "ws"
import {HttpError} from "../http-error.ts"
import {type CDP, connectCDP} from "./cdp.ts"
import {closeChromeTab} from "./chrome-close.ts"
import {openChromeTab} from "./chrome-open.ts"
import type {OpenRequest} from "./chrome-request.ts"
import {type ChromeDeps, findChromeTab} from "./chrome-tab.ts"
import {hasMetrics, restorePlatform, setMetrics, setUserAgent} from "./device.ts"
import {stoppingError} from "./hold-stops.ts"
import type {TakenName} from "./tab-names.ts"
import type {Shown} from "./viewport.ts"

/** A device's layout, and the connection to Chrome that keeps it. */
export interface ChromeHold {
    cdp: CDP
    sessionId: string
    /** Present for a device that gives its size. */
    viewport?: Shown
}

export interface HoldRequest extends OpenRequest {
    /** The name of the tab. */
    tab?: string
    device?: WayuseClient.ChromeDeviceConfig
    maxTime?: number
}

/**
 * Opens a window and sends its tab, and closes the window as the client leaves, the time is up or the tab closes.
 * The device lasts as long as the connection to Chrome that has set it.
 */
export const runHold = async (ws: WebSocket, deps: ChromeDeps, request: HoldRequest): Promise<void> => {
    const {device = {}, maxTime} = request
    // Its close event has gone by, and nothing would end this.
    if (ws.readyState !== ws.OPEN) return

    let over = false
    let leave: (error?: Error) => void
    const left = new Promise<Error | undefined>(resolve => {
        leave = error => {
            over = true
            resolve(error)
        }
    })
    ws.once("close", () => leave())

    // A failure of the open closes the tab too, so this counts only once the tab is there.
    let end: () => void
    const ended = new Promise<void>(resolve => {
        end = resolve
    })

    const cdp = await connectCDP(deps.cdpOrigin, () => leave(new HttpError(503, "Chrome closed the connection")))
    let id: string | undefined
    let page: string | undefined
    let name: TakenName | undefined
    let timer: NodeJS.Timeout | undefined

    // Ahead of the navigation, so the first request has them too.
    const prepare = async (targetId: string): Promise<void> => {
        if (over) throw new Error("The client has left")
        id = targetId
        const {sessionId} = await cdp.send<{sessionId: string}>("Target.attachToTarget", {targetId, flatten: true})
        page = sessionId
        cdp.on("Target.detachedFromTarget", params => params.sessionId === sessionId && end())
        await setUserAgent(cdp, sessionId, device)
        if (!hasMetrics(device)) return
        await setMetrics(cdp, sessionId, device)
        // What the client has left behind is taken off the list already.
        if (over) throw new Error("The client has left")
        const {width, height} = device
        deps.holds.set(targetId, {cdp, sessionId, ...(width != null && {viewport: {width, height: height!}})})
    }

    const open = async (): Promise<void> => {
        const opened = await openChromeTab(deps, request, "add", prepare)
        if (over) return
        name?.assign(opened)
        // It takes a session of its own to the tab.
        const tab = await findChromeTab(deps, opened)
        if (over) return
        await restorePlatform(cdp, page!, device)
        ws.send(JSON.stringify(tab))
        if (maxTime) timer = setTimeout(() => end(), maxTime)
    }

    let done: () => void
    const finished = new Promise<void>(resolve => {
        done = resolve
    })
    const stop = () => {
        leave(stoppingError())
        return finished
    }
    let opening: Promise<void> | undefined

    try {
        deps.holdStops.add(stop)
        if (request.tab) name = deps.names.take(request.tab)
        // The client may leave first. What is still to open then fails, or is closed below.
        opening = open()
        const error = await Promise.race([opening.then(() => ended), left])
        if (error) throw error
    } finally {
        clearTimeout(timer)
        // Ahead of the close, so the next command can have the name at once.
        name?.release()
        if (id) {
            deps.holds.delete(id)
            // The tab is not read: a busy page would keep it open past the time the server has as it stops.
            await closeChromeTab(deps, id, {readState: false}).catch(error => {
                // Whoever closed the tab first has ended this.
                if (!(error instanceof HttpError && error.status === 404)) deps.log(`${id} ${error}`)
            })
        }
        cdp.close()
        // An open still under way closes the tab it has made, so stop() resolves only after it.
        void Promise.allSettled([opening]).then(() => {
            deps.holdStops.delete(stop)
            done()
        })
    }
}
