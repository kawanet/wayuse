import assert from "node:assert/strict"
import {describe, it} from "node:test"
import type {CDP} from "./cdp.ts"
import {clickPage} from "./chrome-input.ts"
import {resolveClickRequest} from "./chrome-request.ts"

const TITLE = "server/chrome/chrome-input.test.ts"

describe(TITLE, () => {
    const click = async (body: object, page: object, rect: object = {}) => {
        const sent: string[] = []
        const send = async (method: string, {type, x, y, expression}: {type?: string, x?: number, y?: number, expression?: string} = {}) => {
            if (expression?.includes('querySelector("#button")')) return {result: {value: {found: true, rect: {x: 10, y: 100, width: 61, height: 30, ...rect}}}}
            if (method === "Runtime.evaluate") return {result: {value: {visibilityState: "visible", left: 0, top: 0, width: 985, height: 785, innerWidth: 1000, innerHeight: 800, ...page}}}
            sent.push(`${type} ${x},${y}`)
        }
        const error = await clickPage({send} as unknown as CDP, "page", "T", resolveClickRequest(body)).then(() => undefined, error => `${error.status} ${error.message}`)
        return {error, sent}
    }

    it("passes the point as it is", async () => {
        const {error, sent} = await click({x: 80.5, y: 115}, {})
        assert.equal(error, undefined)
        assert.deepEqual(sent, ["mouseMoved 80.5,115", "mousePressed 80.5,115", "mouseReleased 80.5,115"])
    })

    it("clicks the center of the element that a selector finds", async () => {
        const {sent} = await click({selector: "#button"}, {})
        assert.equal(sent.at(-1), "mouseReleased 40.5,115")
    })

    it("clicks an element without a size at its place, for what it holds may be shown there", async () => {
        assert.equal((await click({selector: "#button"}, {}, {height: 0})).sent.at(-1), "mouseReleased 40.5,100")
    })

    it("clicks the center of the part that is on the screen", async () => {
        const at = async (rect: object) => (await click({selector: "#button"}, {}, rect)).sent.at(-1)
        assert.equal(await at({y: 765, height: 300}), "mouseReleased 40.5,775")
        assert.equal(await at({y: -280, height: 300}), "mouseReleased 40.5,10")
        assert.equal(await at({x: 965, width: 300}), "mouseReleased 975,115")
        assert.equal(await at({x: -280, width: 300}), "mouseReleased 10,115")
        assert.equal(await at({x: -500, y: -500, width: 3000, height: 3000}), "mouseReleased 492.5,392.5")
    })

    it("refuses an element with no part on the screen, or with one under a scroll bar alone", async () => {
        const at = (rect: object) => click({selector: "#button"}, {}, rect)
        assert.deepEqual(await at({y: 3000}), {error: "400 Out of view: 40.5,3015 (985x785)", sent: []})
        assert.equal((await at({y: -30})).error, "400 Out of view: 40.5,-15 (985x785)")
        assert.equal((await at({x: -61})).error, "400 Out of view: -30.5,115 (985x785)")
        assert.equal((await at({x: 985})).error, "400 Out of view: 1015.5,115 (985x785)")
        assert.equal((await at({y: 787, height: 6})).error, "400 Out of view: 40.5,790 (985x785)")
    })

    it("takes the part that a phone shows, from where it shows the page", async () => {
        const phone = {width: 393, height: 852, innerWidth: 542, innerHeight: 1176}
        const right = {x: 500, y: 50, width: 42, height: 21}
        assert.equal((await click({selector: "#button"}, {...phone, left: 140}, right)).sent.at(-1), "mouseReleased 376.5,60.5")
        assert.equal((await click({selector: "#button"}, phone, right)).error, "400 Out of view: 521,60.5 (393x852)")
        assert.equal((await click({selector: "#button"}, {...phone, left: 140})).error, "400 Out of view: -99.5,115 (393x852)")
        assert.equal((await click({x: 521, y: 60}, phone)).error, undefined)
    })

    it("counts the center from where a phone shows the page, and a point as it is", async () => {
        const moved = {left: 30, top: 60}
        assert.equal((await click({selector: "#button"}, moved)).sent.at(-1), "mouseReleased 20.5,55")
        assert.equal((await click({x: 80.1, y: 115}, moved)).sent.at(-1), "mouseReleased 80.1,115")
    })

    it("refuses a point beyond innerWidth and innerHeight, and a tab that is not shown", async () => {
        for (const [x, y] of [[-1, 5], [5, -1], [1000, 5], [80, 2515]]) assert.deepEqual(await click({x, y}, {}), {error: `400 Out of view: ${x},${y} (1000x800)`, sent: []})
        assert.equal((await click({x: 980, y: 5}, {left: 30})).error, "400 Out of view: 980,5 (1000x800)")
        for (const [x, y] of [[0, 0], [999, 799]]) assert.equal((await click({x, y}, {})).error, undefined)
        assert.equal((await click({x: -20, y: 5}, {left: 30})).error, undefined)
        assert.deepEqual(await click({x: 80, y: 115}, {visibilityState: "hidden"}), {error: "409 Tab is hidden: T", sent: []})
    })
})
