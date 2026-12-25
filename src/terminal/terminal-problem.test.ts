import assert from "node:assert/strict"
import {describe, it} from "node:test"
import {terminalProblemOf} from "./terminal-problem.ts"

const TITLE = "terminal/terminal-problem.test.ts"

describe(TITLE, () => {
    it("lets an image that checks tokens have a terminal", () => {
        assert.equal(terminalProblemOf({auth: {audience: "wayuse"}, terminal: {exec: {}}}), undefined)
        assert.equal(terminalProblemOf({auth: {audience: "wayuse"}}), undefined)
    })

    it("lets an image that checks no token go without a terminal", () => {
        assert.equal(terminalProblemOf({auth: false}), undefined)
    })

    it("refuses exec and run without tokens but allows SSH", () => {
        assert.equal(terminalProblemOf({auth: false, terminal: {}}), undefined)
        assert.equal(terminalProblemOf({auth: false, terminal: {ssh: {}}}), undefined)
        assert.match(terminalProblemOf({auth: false, terminal: {exec: {}}})!, /config\.terminal\.exec is set/)
        assert.match(terminalProblemOf({auth: false, terminal: {run: {test: {}}}})!, /config\.terminal\.run is set/)
    })

    it("refuses opencode in an image that checks no token, and lets it be in any other", () => {
        assert.match(terminalProblemOf({auth: false, apps: {opencode: {}}})!, /^config\.auth is false, and config\.apps\.opencode is set\. /)
        assert.equal(terminalProblemOf({auth: false, apps: {chrome: {channel: "stable", env: {}, policies: {}}}}), undefined)
        assert.equal(terminalProblemOf({auth: {audience: "wayuse"}, apps: {opencode: {}}}), undefined)
    })

    it("refuses VS Code in an image that checks no token, and lets it be in any other", () => {
        assert.match(terminalProblemOf({auth: false, apps: {vscode: {}}})!, /^config\.auth is false, and config\.apps\.vscode is set\. /)
        assert.equal(terminalProblemOf({auth: {audience: "wayuse"}, apps: {vscode: {}}}), undefined)
    })
})
