// The tabs this server has opened, each known until it closes.

import {HttpError} from "../http-error.ts"
import {checkTabId} from "./chrome-request.ts"
import type {SharedCDP} from "./shared-cdp.ts"
import type {TabSession} from "./tab-session.ts"
import type {Shown} from "./viewport.ts"

export interface OpenedTab {
    targetId: string
    /** What a client calls the tab by, in place of its id. */
    name?: string
    openedAt: number
    /** Kept until the tab closes, so what is set for the tab lasts as long. */
    session: TabSession
    /** The share that keeps the tab a device. */
    device?: TabSession
    /** The page's size, as its device has it. */
    viewport?: Shown
    /** Resolves as the tab closes, to an error if Chrome has gone. */
    closed: Promise<Error | undefined>
    /** About to close, so its name is free for another. */
    closing?: boolean
}

export interface OpenedTabs {
    /** Aborted as closeAll() begins. No more tabs are opened from then on, as nothing would close them. */
    stopping: AbortSignal
    /** Keeps the tab that create() makes and returns the id of. */
    add(create: () => Promise<string>): Promise<OpenedTab>
    get(targetId: string): OpenedTab | undefined
    named(name: string): OpenedTab | undefined
    /** The id of a tab, from its id or its name. */
    idOf(tab: string): string
    /** Closes every tab, all at once, for a server that stops. */
    closeAll(): Promise<void>
}

export const stoppingError = (): HttpError => new HttpError(503, "The server is stopping")

export const createOpenedTabs = (chrome: SharedCDP): OpenedTabs => {
    const tabs = new Map<string, OpenedTab>()
    // Chrome may have made the tab of one of these already, so closeAll() waits for them.
    const adding = new Set<Promise<OpenedTab>>()
    const stop = new AbortController()

    const close = async (targetId: string) => (await chrome.connect()).send("Target.closeTarget", {targetId})

    const keep = async (targetId: string): Promise<OpenedTab> => {
        let end!: (error?: Error) => void
        const closed = new Promise<Error | undefined>(resolve => {
            end = resolve
        })
        const session = await chrome.attach(targetId, () => end(new HttpError(503, "Chrome closed the connection")))
        session.on("Target.detachedFromTarget", ({sessionId}) => sessionId === session.sessionId && end())
        const tab: OpenedTab = {targetId, openedAt: Date.now(), session, closed}
        tabs.set(targetId, tab)
        void closed.then(() => {
            tabs.delete(targetId)
            tab.device?.close()
            session.close()
        })
        return tab
    }

    const add = async (create: () => Promise<string>): Promise<OpenedTab> => {
        if (stop.signal.aborted) throw stoppingError()
        const added = create().then(targetId => keep(targetId).catch(async error => {
            await close(targetId).catch(() => undefined)
            throw error
        }))
        adding.add(added)
        return added.finally(() => adding.delete(added))
    }

    const named = (name: string) => [...tabs.values()].find(tab => tab.name === name && !tab.closing)

    const closeAll = async () => {
        stop.abort()
        await Promise.allSettled([...adding, ...tabs.values()].map(async added => {
            const {targetId, closed} = await added
            await close(targetId)
            await closed
        }))
    }

    return {
        stopping: stop.signal,
        add,
        get: targetId => tabs.get(targetId),
        named,
        idOf: tab => {
            if (!tab.startsWith("@")) return checkTabId(tab)
            const found = named(tab)
            if (!found) throw new HttpError(404, `Tab not found: ${tab}`)
            return found.targetId
        },
        closeAll,
    }
}
