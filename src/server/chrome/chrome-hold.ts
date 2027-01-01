import type {WebSocket} from "ws"
import {HttpError} from "../http-error.ts"
import {closeChromeTab} from "./chrome-close.ts"
import type {OpenRequest} from "./chrome-request.ts"
import {showChromeTab} from "./chrome-show.ts"
import {type ChromeDeps, findChromeTab} from "./chrome-tab.ts"
import {type OpenedTab, stoppingError} from "./opened-tabs.ts"

/**
 * Shows the URL and sends its tab, and closes the tab as the client leaves or the time is up. It ends as the tab closes, too.
 */
export const runHold = async (ws: WebSocket, deps: ChromeDeps, request: OpenRequest, maxTime?: number): Promise<void> => {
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
    let timer: NodeJS.Timeout | undefined

    const hold = async (): Promise<void> => {
        const id = await showChromeTab(deps, request, shown => {
            // Nobody is left to close it, and the failure of the open does.
            if (over) throw new Error("The client has left")
            tab = shown
        })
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
        // The client may leave first. What is still to open then fails, as the tab is closed below.
        await Promise.race([hold(), left]).catch(error => {
            throw deps.opened.stopping ? stoppingError() : error
        })
        if (deps.opened.stopping) throw stoppingError()
    } finally {
        clearTimeout(timer)
        if (tab) {
            // Ahead of the close, so the next command can have the name at once.
            tab.closing = true
            // The tab is not read: a busy page would keep it open for as long as it is asked.
            await closeChromeTab(deps, tab.targetId, {readState: false}).catch(error => {
                // Whoever closed the tab first has ended this.
                if (!(error instanceof HttpError && error.status === 404)) deps.log(`${tab!.targetId} ${error}`)
            })
        }
    }
}
