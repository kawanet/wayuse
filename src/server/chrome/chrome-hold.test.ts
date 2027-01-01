import assert from "node:assert/strict"
import {describe, it} from "node:test"
import type {WebSocket} from "ws"
import {type HoldRequest, runHold} from "./chrome-hold.ts"
import type {ChromeDeps} from "./chrome-tab.ts"
import {createSharedCDP} from "./shared-cdp.ts"

const TITLE = "server/chrome/chrome-hold.test.ts"

describe(TITLE, () => {
    it("opens nothing for a client that has left already", async () => {
        const ws = {OPEN: 1, readyState: 3, once: () => undefined} as unknown as WebSocket
        // Nothing listens at the origin, so a connection to Chrome would fail.
        await assert.doesNotReject(runHold(ws, {chrome: createSharedCDP("http://127.0.0.1:9")} as ChromeDeps, {url: "https://example.com/"} as HoldRequest))
    })
})
