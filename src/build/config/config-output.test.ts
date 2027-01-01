import type {WayuseBuild} from "@wayuse/build"
import assert from "node:assert/strict"
import {describe, it} from "node:test"
import {ConfigError} from "./config-check.ts"
import {outputDirOf, runnerOf} from "./config-output.ts"

const TITLE = "build/config/config-output.test.ts"

describe(TITLE, () => {
    it("takes the build directory from the configuration", () => {
        assert.equal(outputDirOf({output: {dir: "my-wayuse"}}), "my-wayuse")
    })

    it("takes the build directory of the command line ahead of the configuration's", () => {
        assert.equal(outputDirOf({output: {dir: "my-wayuse"}}, "other"), "other")
        assert.equal(outputDirOf({}, "other"), "other")
    })

    it("does not take an empty build directory of the command line for none", () => {
        assert.throws(() => outputDirOf({output: {dir: "my-wayuse"}}, ""), /--dir must not be empty/)
    })

    it("refuses to build where neither gives the build directory", () => {
        assert.throws(() => outputDirOf({}), /config\.output\.dir is not set, and --dir is not given/)
        assert.throws(() => outputDirOf({output: {}}), ConfigError)
    })

    it("refuses an empty build directory of the configuration, with one of the command line or without", () => {
        assert.throws(() => outputDirOf({output: {dir: ""}}), /config\.output\.dir must not be empty/)
        assert.throws(() => outputDirOf({output: {dir: ""}}, "other"), /config\.output\.dir must not be empty/)
    })

    it("takes Docker Compose for the runner unless output.runner names the scripts, and refuses any other", () => {
        assert.equal(runnerOf({}), "compose")
        assert.equal(runnerOf({output: {dir: "my-wayuse"}}), "compose")
        assert.equal(runnerOf({output: {runner: "compose"}}), "compose")
        assert.equal(runnerOf({output: {runner: "sh"}}), "sh")
        assert.equal(runnerOf({output: {runner: "devcontainer"}}), "devcontainer")
        assert.throws(() => runnerOf({output: {runner: "docker"}} as unknown as WayuseBuild.Config), /config\.output\.runner takes "compose", "sh" or "devcontainer": "docker"/)
        assert.throws(() => runnerOf({output: {runner: ["sh"]}} as unknown as WayuseBuild.Config), ConfigError)
    })

    it("takes the runner of the command line ahead of the configuration's, which is checked all the same", () => {
        assert.equal(runnerOf({output: {runner: "sh"}}, "devcontainer"), "devcontainer")
        assert.equal(runnerOf({}, "sh"), "sh")
        assert.throws(() => runnerOf({}, "docker"), /--runner takes "compose", "sh" or "devcontainer": "docker"/)
        assert.throws(() => runnerOf({}, ""), /--runner takes/)
        assert.throws(() => runnerOf({output: {runner: "docker"}} as unknown as WayuseBuild.Config, "sh"), /config\.output\.runner takes/)
    })

    it("refuses a build directory that is not a string, and an item of output it does not know", () => {
        assert.throws(() => outputDirOf({output: {dir: 1}} as unknown as WayuseBuild.Config, "other"), ConfigError)
        assert.throws(() => outputDirOf({output: {file: "my-wayuse"}} as unknown as WayuseBuild.Config, "other"), ConfigError)
    })
})
