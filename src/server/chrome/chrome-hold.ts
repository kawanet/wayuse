import type {WayuseClient} from "wayuse"
import type {WebSocket} from "ws"
import {HttpError} from "../http-error.ts"
import {closeChromeTab} from "./chrome-close.ts"
import {openChromeTab} from "./chrome-open.ts"
import type {OpenRequest} from "./chrome-request.ts"
import {type ChromeDeps, findChromeTab} from "./chrome-tab.ts"
import {hasMetrics, setMetrics, setUserAgent} from "./device.ts"
import {type OpenedTab, stoppingError} from "./opened-tabs.ts"
import type {TakenName} from "./tab-names.ts"

export interface HoldRequest extends OpenRequest {
    /** The name of the tab. */
    tab?: string
    device?: WayuseClient.ChromeDeviceConfig
    maxTime?: number
}

/**
 * Opens a window and sends its tab, and closes the window as the client leaves, the time is up or the tab closes.
 */
export const runHold = async (ws: WebSocket, deps: ChromeDeps, request: HoldRequest): Promise<void> => {
    const {device = {}, maxTime} = request
    // Its close event has gone by, and nothing would end this.
    if (ws.readyState !== ws.OPEN) return

    let over = false
    const left = new Promise<void>(resolve => {
        ws.once("close", () => {
            over = true
            resolve()
        })
    })

    let tab: OpenedTab | undefined
    let name: TakenName | undefined
    let timer: NodeJS.Timeout | undefined

    // Ahead of the navigation, so the first request has them too.
    const prepare = async (opened: OpenedTab): Promise<void> => {
        // Nobody is left to close it, and the failure of the open does.
        if (over) throw new Error("The client has left")
        tab = opened
        const {session} = tab
        await setUserAgent(session, device)
        if (!hasMetrics(device)) return
        await setMetrics(session, session.sessionId, device)
        const {width, height} = device
        if (width != null) tab.viewport = {width, height: height!}
    }

    const hold = async (): Promise<void> => {
        const id = await openChromeTab(deps, request, "add", prepare)
        if (over) return
        name?.assign(id)
        const found = await findChromeTab(deps, id)
        if (over) return
        ws.send(JSON.stringify(found))
        const late = new Promise<undefined>(resolve => {
            if (maxTime) timer = setTimeout(() => resolve(undefined), maxTime)
        })
        const error = await Promise.race([tab!.closed, late])
        if (error) throw error
    }

    try {
        if (request.tab) name = deps.names.take(request.tab)
        // The client may leave first. What is still to open then fails, as the tab is closed below.
        await Promise.race([hold(), left]).catch(error => {
            throw deps.opened.stopping ? stoppingError() : error
        })
        if (deps.opened.stopping) throw stoppingError()
    } finally {
        clearTimeout(timer)
        // Ahead of the close, so the next command can have the name at once.
        name?.release()
        // The tab is not read: a busy page would keep it open for as long as it is asked.
        if (tab) await closeChromeTab(deps, tab.targetId, {readState: false}).catch(error => {
            // Whoever closed the tab first has ended this.
            if (!(error instanceof HttpError && error.status === 404)) deps.log(`${tab!.targetId} ${error}`)
        })
    }
}
