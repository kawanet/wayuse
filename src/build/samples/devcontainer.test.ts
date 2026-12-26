// samples/devcontainer, which writes the directory an editor opens as a dev container.

import assert from "node:assert/strict"
import {describe, it} from "node:test"
import sample from "../../../packages/build/samples/devcontainer/wayuse.config.ts"
import {resolveConfig} from "../config.ts"
import {outputDirOf, runnerOf} from "../config/config-output.ts"
import {generatedFilesOf} from "../generated-files.ts"

const TITLE = "build/samples/devcontainer.test.ts"

describe(TITLE, () => {
    it("writes devcontainer.json where an editor looks for it", () => {
        const config = resolveConfig(sample, "wayuse.config.ts")
        const files = generatedFilesOf(config, {runner: runnerOf(sample)})
        assert.equal(outputDirOf(sample), ".devcontainer")
        assert.ok(files["devcontainer.json"])
    })

    // A configuration that imports the sample gets the .mjs, as the package exports it.
    it("ships as .mjs too, with what the .ts has", async () => {
        const {default: shipped} = await import("@wayuse/build/samples/devcontainer/wayuse.config.mjs")
        assert.deepEqual(shipped, sample)
    })
})
