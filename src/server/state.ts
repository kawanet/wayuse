import {type BrowserContexts, createBrowserContexts} from "./chrome/browser-context.ts"
import {type HoldStops, createHoldStops} from "./chrome/hold-stops.ts"
import {type SharedCDP, createSharedCDP} from "./chrome/shared-cdp.ts"
import {type TabNames, createTabNames} from "./chrome/tab-names.ts"
import type {Shown} from "./chrome/viewport.ts"
import {DEFAULT_CDP_ORIGIN} from "./defaults.ts"
import {type SwayLocks, createSwayLocks} from "./sway/sway-lock.ts"
import {createSerializerByKey} from "./utils/serialize-by-key.ts"

/** What one server remembers. Its routes and its WebSockets share it. */
export interface ServerState {
    locks: SwayLocks
    contexts: BrowserContexts
    /** When this server opened a tab, by the tab's id. */
    opened: Map<string, number>
    chrome: SharedCDP
    /** The size of each tab held with a device's, by the tab's id. */
    viewports: Map<string, Shown>
    names: TabNames
    holdStops: HoldStops
    /** One capture at a time per tab: each would change the height or the DOM's node ids of another. */
    withTab<T>(id: string, fn: () => Promise<T>): Promise<T>
}

export const createServerState = (log: (message: string) => void, cdpOrigin = DEFAULT_CDP_ORIGIN): ServerState => ({
    locks: createSwayLocks(),
    contexts: createBrowserContexts(log),
    opened: new Map(),
    chrome: createSharedCDP(cdpOrigin),
    viewports: new Map(),
    names: createTabNames(),
    holdStops: createHoldStops(),
    withTab: createSerializerByKey(),
})
