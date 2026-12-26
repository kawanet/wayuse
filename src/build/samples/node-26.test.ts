// samples/node-26, which builds on an image of Node.js and runs as the user of that image.

import assert from "node:assert/strict"
import {describe, it} from "node:test"
import sample from "../../../packages/build/samples/node-26/wayuse.config.ts"
import {resolveConfig} from "../config.ts"
import {dockerOf} from "../config/config-docker.ts"
import {generatedFilesOf} from "../generated-files.ts"

const TITLE = "build/samples/node-26.test.ts"

describe(TITLE, () => {
    it("builds on the image, and installs no Node.js", () => {
        const config = resolveConfig(sample, "wayuse.config.ts")
        const dockerfile = generatedFilesOf(config, {docker: dockerOf(sample)})["Dockerfile"]!
        assert.match(dockerfile, /^FROM node:26-trixie$/m)
        assert.doesNotMatch(dockerfile, /nodejs\.org/)
        assert.match(dockerfile, /^USER node$/m)
    })

    // A configuration that imports the sample gets the .mjs, as the package exports it.
    it("ships as .mjs too, with what the .ts has", async () => {
        const {default: shipped} = await import("@wayuse/build/samples/node-26/wayuse.config.mjs")
        assert.deepEqual(shipped, sample)
    })
})
