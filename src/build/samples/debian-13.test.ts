// samples/debian-13, which builds on Debian 13 and leaves every other setting to its default.

import assert from "node:assert/strict"
import {describe, it} from "node:test"
import sample from "../../../packages/build/samples/debian-13/wayuse.config.ts"
import {resolveConfig} from "../config.ts"
import {dockerOf} from "../config/config-docker.ts"
import {generatedFilesOf} from "../generated-files.ts"

const TITLE = "build/samples/debian-13.test.ts"

describe(TITLE, () => {
    it("builds on Debian 13", () => {
        const config = resolveConfig(sample, "wayuse.config.ts")
        const dockerfile = generatedFilesOf(config, {docker: dockerOf(sample)})["Dockerfile"]!
        assert.match(dockerfile, /^FROM debian:trixie$/m)
    })

    // A configuration that imports the sample gets the .mjs, as the package exports it.
    it("ships as .mjs too, with what the .ts has", async () => {
        const {default: shipped} = await import("@wayuse/build/samples/debian-13/wayuse.config.mjs")
        assert.deepEqual(shipped, sample)
    })
})
