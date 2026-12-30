import assert from "node:assert/strict"
import {describe, it} from "node:test"
import type {CDP} from "./cdp.ts"
import {clickPage} from "./chrome-input.ts"
import {resolveClickRequest} from "./chrome-request.ts"

const TITLE = "server/chrome/chrome-input.test.ts"

describe(TITLE, () => {
    const click = async (body: object, page: object) => {
        const sent: string[] = []
        const send = async (method: string, {type, x, y, expression}: {type?: string, x?: number, y?: number, expression?: string} = {}) => {
            if (expression?.includes('querySelector("#button")')) return {result: {value: {found: true, rect: {x: 10, y: 100, width: 61, height: 30}}}}
            if (expression?.includes('querySelector("#empty")')) return {result: {value: {found: true, rect: {x: 10, y: 100, width: 61, height: 0}}}}
            if (method === "Runtime.evaluate") return {result: {value: {visibilityState: "visible", left: 0, top: 0, width: 1000, height: 800, ...page}}}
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
        assert.equal((await click({selector: "#empty"}, {})).sent.at(-1), "mouseReleased 40.5,100")
    })

    it("counts the center from where a phone shows the page, and a point as it is", async () => {
        const moved = {left: 30, top: 60}
        assert.equal((await click({selector: "#button"}, moved)).sent.at(-1), "mouseReleased 10.5,55")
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
