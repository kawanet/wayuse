import assert from "node:assert/strict"
import {describe, it} from "node:test"
import {checkParams, paramsOf} from "./check-params.ts"

const TITLE = "server/utils/check-params.test.ts"

const RULES = {url: true, slot: false} as const

describe(TITLE, () => {
    it("takes the listed names, and \"_\" of any value", () => {
        const input = {url: "x", slot: "y", _: "123"}
        assert.equal(checkParams(input, RULES), input)
    })

    it("refuses a name that is not listed, even one without a value", () => {
        for (const name of ["slots", "toString", "__proto__"]) {
            assert.throws(() => checkParams({url: "x", ...JSON.parse(`{"${name}": null}`)}, RULES), {status: 400, message: `Unknown parameter: ${name}`})
        }
    })

    it("refuses a required name that has no value", () => {
        for (const input of [{}, {url: null}, {url: undefined}]) {
            assert.throws(() => checkParams<unknown, typeof RULES>(input, RULES), {status: 400, message: "Missing parameter: url"})
        }
    })

    it("finds no name in a JSON value that is not an object", () => {
        for (const json of ["hello", ["x"], 1, true, null, undefined]) assert.deepEqual(paramsOf(json), {}, JSON.stringify(json))
        assert.deepEqual(paramsOf({url: "x"}), {url: "x"})
    })

    // Checked by tsc, not as the test runs.
    it("tells the type that a required parameter is there", () => {
        const input: Record<string, unknown> = {url: "x"}
        const checked = checkParams(input, RULES)
        const url: {} = checked.url
        // @ts-expect-error an optional one may not be there
        const slot: {} = checked.slot
        assert.deepEqual([url, slot], ["x", undefined])
    })
})
