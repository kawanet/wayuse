// samples/runner-sh, for a host without Docker Compose.

import assert from "node:assert/strict"
import {describe, it} from "node:test"
import sample from "../../../packages/build/samples/runner-sh/wayuse.config.ts"
import {resolveConfig} from "../config.ts"
import {outputDirOf, runnerOf} from "../config/config-output.ts"
import {generatedFilesOf} from "../generated-files.ts"

const TITLE = "build/samples/runner-sh.test.ts"

describe(TITLE, () => {
    it("writes both shell scripts without a Compose file", () => {
        const config = resolveConfig(sample, "wayuse.config.ts")
        const files = generatedFilesOf(config, {runner: runnerOf(sample)})
        assert.equal(outputDirOf(sample), "docker/wayuse")
        assert.ok(files["docker-build.sh"])
        assert.ok(files["docker-run.sh"])
        assert.equal(files["compose.yml"], undefined)
    })

    // A configuration that imports the sample gets the .mjs, as the package exports it.
    it("ships as .mjs too, with what the .ts has", async () => {
        const {default: shipped} = await import("@wayuse/build/samples/runner-sh/wayuse.config.mjs")
        assert.deepEqual(shipped, sample)
    })
})
