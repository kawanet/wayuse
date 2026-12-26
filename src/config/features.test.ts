import assert from "node:assert/strict"
import {describe, it} from "node:test"
import {hasApiTools, hasChrome, hasExec, hasOpencode, hasRedir, hasRun, hasSsh, hasVscode, needsPty} from "./features.ts"

describe("config/features", () => {
    it("has no feature in a configuration without one", () => {
        const config = {apps: {}}
        assert.equal(hasChrome(config), false)
        assert.equal(hasOpencode(config), false)
        assert.equal(hasRedir(config), false)
        assert.equal(hasVscode(config), false)
        assert.equal(hasExec(config), false)
        assert.equal(hasRun(config), false)
        assert.equal(hasSsh(config), false)
        assert.equal(needsPty(config), false)
    })

    it("has no feature in a configuration without apps", () => {
        assert.equal(hasChrome({}), false)
        assert.equal(hasSsh({}), false)
    })

    it("has each application that is set", () => {
        assert.equal(hasOpencode({apps: {opencode: {}}}), true)
        assert.equal(hasVscode({apps: {opencode: {}}}), false)
        assert.equal(hasVscode({apps: {vscode: {}}}), true)
        assert.equal(hasRedir({apps: {redir: {ports: {8080: "127.0.0.1:80"}}}}), true)
    })

    it("has each item of the terminal that is set", () => {
        assert.equal(hasExec({terminal: {exec: {}}}), true)
        assert.equal(hasRun({terminal: {exec: {}}}), false)
        assert.equal(hasRun({terminal: {run: {bash: {}}}}), true)
        assert.equal(hasSsh({terminal: {ssh: {}}}), true)
    })

    it("needs a pty for exec and for run, and not for ssh", () => {
        assert.equal(needsPty({terminal: {exec: {}}}), true)
        assert.equal(needsPty({terminal: {run: {bash: {}}}}), true)
        assert.equal(needsPty({terminal: {ssh: {}}}), false)
    })

    it("has API Tools in a console that does not say false for them", () => {
        assert.equal(hasApiTools({console: {}}), true)
        assert.equal(hasApiTools({console: {apiTools: true}}), true)
        assert.equal(hasApiTools({console: {apiTools: false}}), false)
        assert.equal(hasApiTools({}), false)
    })

    it("lets the setting be read after it", () => {
        const config = {terminal: {ssh: {inheritContext: true}}}
        assert.equal(hasSsh(config) && config.terminal.ssh.inheritContext, true)
    })
})
