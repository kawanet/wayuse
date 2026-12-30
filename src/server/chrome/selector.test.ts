import assert from "node:assert/strict"
import {describe, it} from "node:test"
import type {CDP} from "./cdp.ts"
import {checkSelector, findNode, readRect} from "./selector.ts"

const TITLE = "server/chrome/selector.test.ts"

describe(TITLE, () => {
    it("takes any text as a selector, and refuses an empty one", () => {
        assert.equal(checkSelector(undefined), undefined)
        assert.equal(checkSelector("video#player"), "video#player")
        for (const selector of ["", " ", 1, ["a"]]) assert.throws(() => checkSelector(selector), /Invalid selector: /, JSON.stringify(selector))
    })

    it("tells a selector that is wrong from an element that is missing or not shown", async () => {
        const read = (answer: object) => readRect({send: async () => answer} as unknown as CDP, "page", "#a").then(rect => rect, error => `${error.status} ${error.message}`)
        const rect = {x: 10, y: 20, width: 30, height: 40}
        assert.deepEqual(await read({result: {value: {found: true, rect}}}), rect)
        assert.equal(await read({result: {}, exceptionDetails: {}}), '400 Invalid selector: "#a"')
        assert.equal(await read({result: {value: {found: false}}}), "404 Element not found: #a")
        assert.equal(await read({result: {value: {found: true}}}), "409 Element is not shown: #a")
    })

    it("finds the node of an element, and tells the errors apart", async () => {
        const find = (answer: () => object) => findNode({send: async () => answer()} as unknown as CDP, "page", 1, "#a").catch(error => `${error.status ?? ""} ${error.message}`)
        const failure = (message: string) => () => {
            throw new Error(message)
        }
        assert.equal(await find(() => ({nodeId: 7})), 7)
        assert.equal(await find(() => ({nodeId: 0})), "404 Element not found: #a")
        assert.equal(await find(failure("DOM.querySelector: DOM Error while querying")), '400 Invalid selector: "#a"')
        assert.equal(await find(failure("DOM.querySelector: CDP closed")), " DOM.querySelector: CDP closed")
    })
})
