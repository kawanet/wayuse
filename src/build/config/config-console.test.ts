import assert from "node:assert/strict"
import {describe, it} from "node:test"
import {VERSION} from "../version.ts"
import {ConfigError} from "./config-check.ts"
import {consoleTerserOf, consoleVarsOf} from "./config-console.ts"

const TITLE = "build/config/config-console.test.ts"

describe(TITLE, () => {
    it("takes the values of the pages as given, an empty one among them, and the defaults for the rest", () => {
        assert.deepEqual(consoleVarsOf({}), {title: "wayuse", version: VERSION})
        assert.deepEqual(consoleVarsOf({console: {vars: {title: "my-wayuse"}}}), {title: "my-wayuse", version: VERSION})
        assert.deepEqual(consoleVarsOf({console: {vars: {icon: "", notice: "<b>", version: "preview"}}}), {icon: "", title: "wayuse", version: "preview", notice: "<b>"})
        const title = null as unknown as string
        assert.deepEqual(consoleVarsOf({console: {vars: {title}}}), {title: "wayuse", version: VERSION})
    })

    it("refuses a value of the pages that is not a string", () => {
        const vars = {title: 1} as unknown as Record<string, string>
        assert.throws(() => consoleVarsOf({console: {vars}}), ConfigError)
        const list = ["my-wayuse"] as unknown as Record<string, string>
        assert.throws(() => consoleVarsOf({console: {vars: list}}), ConfigError)
    })

    it("makes the console's scripts small unless the configuration says not to", () => {
        assert.equal(consoleTerserOf({}), true)
        assert.equal(consoleTerserOf({console: {terser: false}}), false)
        assert.equal(consoleTerserOf({console: {terser: true}}), true)
        const terser = "no" as unknown as boolean
        assert.throws(() => consoleTerserOf({console: {terser}}), ConfigError)
    })
})
