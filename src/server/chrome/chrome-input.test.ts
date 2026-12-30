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
            if (method === "Runtime.evaluate") return {result: {value: {visibilityState: "visible", size: "1000x800", inView: true, ...page}}}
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

    it("refuses a point where the page has no element, and a tab that is not shown", async () => {
        assert.deepEqual(await click({x: 80, y: 2515}, {inView: false}), {error: "400 Out of view: 80,2515 (1000x800)", sent: []})
        assert.deepEqual(await click({x: 80, y: 115}, {visibilityState: "hidden"}), {error: "409 Tab is hidden: T", sent: []})
    })
})
