import assert from "node:assert/strict"
import {describe, it} from "node:test"
import {config} from "../../test-utils/build-config.ts"
import {HttpError} from "../http-error.ts"
import {checkSlotSize} from "./slot-size.ts"

const TITLE = "server/slot/slot-size.test.ts"

describe(TITLE, () => {
    const screen = {...config.screen!, minWidth: 500, maxWidth: 1920, minHeight: 600, maxHeight: 1200}

    it("takes a size within the bounds of the screen, ends included", () => {
        assert.deepEqual(checkSlotSize(screen, 500, 600), {width: 500, height: 600})
        assert.deepEqual(checkSlotSize(screen, 1920, 1200), {width: 1920, height: 1200})
    })

    it("refuses a size outside the bounds, or what is not an integer", () => {
        const refused: [unknown, unknown][] = [[499, 600], [1921, 600], [500, 599], [500, 1201], [800.5, 700], ["800", 700], [800, null], [undefined, 700], [undefined, undefined]]
        for (const [width, height] of refused) {
            assert.throws(() => checkSlotSize(screen, width, height), (error: HttpError) => error.status === 400, `${width}x${height}`)
        }
    })
})
