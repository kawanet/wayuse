import assert from "node:assert/strict"
import {describe, it} from "node:test"
import {connectHold, createHoldServer} from "../../test-utils/hold-server.ts"
import {statusOf} from "../../test-utils/ws-client.ts"

const TITLE = "server/chrome/hold-handler.test.ts"

const URL = "https://example.com/"

describe(TITLE, () => {
    it("refuses a first message that is wrong, before Chrome is asked", async t => {
        const refusals: [unknown, string][] = [
            ["{", "Invalid request"],
            [{}, "Missing parameter: url"],
            [{url: URL, maxtime: 500}, "Unknown parameter: maxtime"],
            [{url: URL, tab: "phone"}, 'Invalid tab: "phone"'],
            [{url: URL, device: "tablet"}, "Unknown device: tablet"],
            [{url: URL, device: "toString"}, "Unknown device: toString"],
            [{url: URL, device: ["phone"]}, "Unknown device: phone"],
            [{url: URL, maxTime: 0}, "Invalid maxTime: 0 (1 to 2147483647)"],
            [{url: URL, wait: "load"}, "Unknown parameter: wait"],
        ]
        await Promise.all(refusals.map(async ([first, reason]) => {
            const {closed, sent, received} = await connectHold(t, first)
            assert.equal(await closed, `1008 ${reason}`)
            assert.deepEqual([sent, received], [[], []])
        }))
    })

    it("takes a token as the other WebSockets do", async t => {
        const {origin} = await createHoldServer(t)
        assert.equal(await statusOf(`http://${origin}/app/chrome/hold`), 401)
    })
})
