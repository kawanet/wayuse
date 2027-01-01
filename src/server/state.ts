import {type BrowserContexts, createBrowserContexts} from "./chrome/browser-context.ts"
import type {ChromeHold} from "./chrome/chrome-hold.ts"
import {type TabNames, createTabNames} from "./chrome/tab-names.ts"
import {type SwayLocks, createSwayLocks} from "./sway/sway-lock.ts"
import {createSerializerByKey} from "./utils/serialize-by-key.ts"

/** What one server remembers. Its routes and its WebSockets share it. */
export interface ServerState {
    locks: SwayLocks
    contexts: BrowserContexts
    /** When this server opened a tab, by the tab's id. */
    opened: Map<string, number>
    /** The tabs held with a device's layout, by their ids. */
    holds: Map<string, ChromeHold>
    names: TabNames
    /** One for each window held now. It closes the window, and resolves once its tab is closed. */
    holdStops: Set<() => Promise<void>>
    /** One capture at a time per tab, so none is taken at the height of another. */
    withTab<T>(id: string, fn: () => Promise<T>): Promise<T>
}

export const createServerState = (log: (message: string) => void): ServerState => ({
    locks: createSwayLocks(),
    contexts: createBrowserContexts(log),
    opened: new Map(),
    holds: new Map(),
    names: createTabNames(),
    holdStops: new Set(),
    withTab: createSerializerByKey(),
})
