import assert from "node:assert/strict"
import {describe, it} from "node:test"
import {MAX_OUTPUTS} from "../screen/outputs.ts"
import {keyProblemOf, screenOutputsProblemOf} from "./cli.ts"

const TITLE = "server/cli.test.ts"

describe(TITLE, () => {
    it("is in service with a key", () => {
        assert.equal(keyProblemOf("KEY"), undefined)
    })

    it("is out of service without a key", () => {
        assert.match(keyProblemOf(undefined)!, /^WAYUSE_JWT_PUBLIC_KEY is not set/)
        assert.match(keyProblemOf("")!, /^WAYUSE_JWT_PUBLIC_KEY is not set/)
    })

    it("is in service for a number of screens the image lays out", () => {
        assert.equal(screenOutputsProblemOf(true, "1"), undefined)
        assert.equal(screenOutputsProblemOf(true, String(MAX_OUTPUTS)), undefined)
        assert.equal(screenOutputsProblemOf(true, `0${MAX_OUTPUTS}`), undefined)
    })

    // The start scripts take the image's own number then.
    it("is in service without a number of screens", () => {
        assert.equal(screenOutputsProblemOf(true, undefined), undefined)
        assert.equal(screenOutputsProblemOf(true, ""), undefined)
    })

    it("is out of service for a number of screens the image does not lay out", () => {
        assert.equal(screenOutputsProblemOf(true, "0"), `WAYUSE_SCREEN_OUTPUTS must be an integer from 1 to ${MAX_OUTPUTS}: 0`)
        assert.equal(screenOutputsProblemOf(true, String(MAX_OUTPUTS + 1)), `WAYUSE_SCREEN_OUTPUTS must be an integer from 1 to ${MAX_OUTPUTS}: ${MAX_OUTPUTS + 1}`)
    })

    it("takes no number but 0 for an image without a screen", () => {
        assert.equal(screenOutputsProblemOf(false, undefined), undefined)
        assert.equal(screenOutputsProblemOf(false, "0"), undefined)
        assert.match(screenOutputsProblemOf(false, "1")!, /^config\.screen\.outputs is 0, and WAYUSE_SCREEN_OUTPUTS is set/)
        assert.match(screenOutputsProblemOf(false, "abc")!, /^config\.screen\.outputs is 0, and WAYUSE_SCREEN_OUTPUTS is set/)
    })

    it("is out of service for a number of screens not in digits alone", () => {
        assert.equal(screenOutputsProblemOf(true, "abc"), `WAYUSE_SCREEN_OUTPUTS must be an integer from 1 to ${MAX_OUTPUTS}: "abc"`)
        assert.equal(screenOutputsProblemOf(true, "1.5"), `WAYUSE_SCREEN_OUTPUTS must be an integer from 1 to ${MAX_OUTPUTS}: "1.5"`)
        assert.equal(screenOutputsProblemOf(true, " 2"), `WAYUSE_SCREEN_OUTPUTS must be an integer from 1 to ${MAX_OUTPUTS}: " 2"`)
        assert.equal(screenOutputsProblemOf(true, "-1"), `WAYUSE_SCREEN_OUTPUTS must be an integer from 1 to ${MAX_OUTPUTS}: "-1"`)
    })
})
