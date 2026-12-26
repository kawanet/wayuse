// samples/devcontainer-node-26, a dev container on an image of Dev Containers that has Node.js and its own user.

import assert from "node:assert/strict"
import {describe, it} from "node:test"
import sample from "../../../packages/build/samples/devcontainer-node-26/wayuse.config.ts"
import {resolveConfig} from "../config.ts"
import {dockerOf} from "../config/config-docker.ts"
import {runnerOf} from "../config/config-output.ts"
import {generatedFilesOf} from "../generated-files.ts"

const TITLE = "build/samples/devcontainer-node-26.test.ts"

describe(TITLE, () => {
    it("builds on the image, and runs as the user an editor enters as", () => {
        const config = resolveConfig(sample, "wayuse.config.ts")
        const files = generatedFilesOf(config, {runner: runnerOf(sample), docker: dockerOf(sample)})
        const dockerfile = files["Dockerfile"]!
        assert.match(dockerfile, /^FROM mcr\.microsoft\.com\/devcontainers\/javascript-node:26-trixie$/m)
        assert.doesNotMatch(dockerfile, /nodejs\.org/)
        assert.match(dockerfile, /^USER node$/m)
        assert.match(files["devcontainer.json"]!, /^ {2}"remoteUser": "node",$/m)
    })

    // A configuration that imports the sample gets the .mjs, as the package exports it.
    it("ships as .mjs too, with what the .ts has", async () => {
        const {default: shipped} = await import("@wayuse/build/samples/devcontainer-node-26/wayuse.config.mjs")
        assert.deepEqual(shipped, sample)
    })
})
