import assert from "node:assert/strict"
import {describe, it} from "node:test"
import {resolveConfig} from "./config.ts"
import {hasPart} from "./console-parts.ts"

const TITLE = "build/console-parts.test.ts"

const FILE = "wayuse.config.ts"

describe(TITLE, () => {
    it("has the files of no feature in every image", () => {
        const config = resolveConfig({}, FILE)
        assert.equal(hasPart(config, "index.html"), true)
        assert.equal(hasPart(config, "js/monitor.js"), true)
        assert.equal(hasPart(config, "vendor/novnc.js"), true)
    })

    it("has the files of the terminal only with terminal.run", () => {
        const none = resolveConfig({terminal: {exec: {}, ssh: {}}}, FILE)
        assert.equal(hasPart(none, "terminal"), false)
        assert.equal(hasPart(none, "terminal/index.html"), false)
        assert.equal(hasPart(none, "js/terminal.js"), false)
        assert.equal(hasPart(none, "vendor/xterm.js"), false)

        const run = resolveConfig({terminal: {run: {bash: {command: "bash"}}}}, FILE)
        assert.equal(hasPart(run, "terminal"), true)
        assert.equal(hasPart(run, "terminal/index.html"), true)
        assert.equal(hasPart(run, "js/terminal.js"), true)
        assert.equal(hasPart(run, "vendor/xterm.js"), true)
    })

    it("has the files of each application only with it", () => {
        const opencode = resolveConfig({apps: {opencode: {}}}, FILE)
        assert.equal(hasPart(opencode, "opencode/index.html"), true)
        assert.equal(hasPart(opencode, "js/opencode.js"), true)
        assert.equal(hasPart(opencode, "vscode/index.html"), false)
        assert.equal(hasPart(opencode, "js/vscode.js"), false)

        const vscode = resolveConfig({apps: {vscode: {}}}, FILE)
        assert.equal(hasPart(vscode, "opencode/index.html"), false)
        assert.equal(hasPart(vscode, "vscode/index.html"), true)
    })

    it("has the files of API Tools unless the console says false for them", () => {
        assert.equal(hasPart(resolveConfig({}, FILE), "api/index.html"), true)
        assert.equal(hasPart(resolveConfig({}, FILE), "js/api.js"), true)
        const none = resolveConfig({console: {apiTools: false}}, FILE)
        assert.equal(hasPart(none, "api/index.html"), false)
        assert.equal(hasPart(none, "js/api.js"), false)
    })

    it("has the script the applications share with either of them", () => {
        assert.equal(hasPart(resolveConfig({}, FILE), "js/app-entry.js"), false)
        assert.equal(hasPart(resolveConfig({apps: {opencode: {}}}, FILE), "js/app-entry.js"), true)
        assert.equal(hasPart(resolveConfig({apps: {vscode: {}}}, FILE), "js/app-entry.js"), true)
    })
})
