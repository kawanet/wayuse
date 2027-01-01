import {type BrowserContexts, createBrowserContexts} from "./chrome/browser-context.ts"
import {type OpenedTabs, createOpenedTabs} from "./chrome/opened-tabs.ts"
import {type SharedCDP, createSharedCDP} from "./chrome/shared-cdp.ts"
import {DEFAULT_CDP_ORIGIN} from "./defaults.ts"
import {type SwayLocks, createSwayLocks} from "./sway/sway-lock.ts"
import {createSerializerByKey} from "./utils/serialize-by-key.ts"

/** What one server remembers. Its routes and its WebSockets share it. */
export interface ServerState {
    locks: SwayLocks
    contexts: BrowserContexts
    chrome: SharedCDP
    opened: OpenedTabs
    /** One open at a time per name of a tab. */
    withName<T>(name: string, fn: () => Promise<T>): Promise<T>
    /** One capture at a time per tab: each would change the height or the DOM's node ids of another. */
    withTab<T>(id: string, fn: () => Promise<T>): Promise<T>
}

export const createServerState = (log: (message: string) => void, cdpOrigin = DEFAULT_CDP_ORIGIN): ServerState => {
    const chrome = createSharedCDP(cdpOrigin)
    return {
        locks: createSwayLocks(),
        contexts: createBrowserContexts(log),
        chrome,
        opened: createOpenedTabs(chrome),
        withName: createSerializerByKey(),
        withTab: createSerializerByKey(),
    }
}
