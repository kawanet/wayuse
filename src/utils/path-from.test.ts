import assert from "node:assert/strict"
import {describe, it} from "node:test"
import {pathFrom} from "./path-from.ts"

const TITLE = "utils/path-from.test.ts"

describe(TITLE, () => {
    it("leaves a path as it is without a cwd", () => {
        assert.equal(pathFrom(undefined, "x/"), "x/")
        assert.equal(pathFrom(undefined, "link/../x"), "link/../x")
        assert.equal(pathFrom("", "x"), "x")
    })

    it("leaves an absolute path as it is, with a cwd or not", () => {
        assert.equal(pathFrom("/work", "/etc/../x/"), "/etc/../x/")
        assert.equal(pathFrom(undefined, "/etc/../x/"), "/etc/../x/")
    })

    it("puts the cwd before a relative path, and normalizes nothing", () => {
        assert.equal(pathFrom("/work", "x"), "/work/x")
        assert.equal(pathFrom("/work", "link/../x"), "/work/link/../x")
        assert.equal(pathFrom("/work", "x/"), "/work/x/")
        assert.equal(pathFrom("/work/", "x"), "/work/x")
        assert.equal(pathFrom("sub", "x"), "sub/x")
    })
})
