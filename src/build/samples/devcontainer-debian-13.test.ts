// samples/devcontainer-debian-13, a dev container on the Debian 13 image of Dev Containers, as the user of that image.

import assert from "node:assert/strict"
import {describe, it} from "node:test"
import sample from "../../../packages/build/samples/devcontainer-debian-13/wayuse.config.ts"
import {resolveConfig} from "../config.ts"
import {dockerOf} from "../config/config-docker.ts"
import {runnerOf} from "../config/config-output.ts"
import {generatedFilesOf} from "../generated-files.ts"

const TITLE = "build/samples/devcontainer-debian-13.test.ts"

describe(TITLE, () => {
    it("builds on the image, and runs as the user an editor enters as", () => {
        const config = resolveConfig(sample, "wayuse.config.ts")
        const files = generatedFilesOf(config, {runner: runnerOf(sample), docker: dockerOf(sample)})
        const dockerfile = files["Dockerfile"]!
        assert.match(dockerfile, /^FROM mcr\.microsoft\.com\/devcontainers\/base:trixie$/m)
        assert.match(dockerfile, /^USER vscode$/m)
        assert.match(files["devcontainer.json"]!, /^ {2}"remoteUser": "vscode",$/m)
    })

    // A configuration that imports the sample gets the .mjs, as the package exports it.
    it("ships as .mjs too, with what the .ts has", async () => {
        const {default: shipped} = await import("@wayuse/build/samples/devcontainer-debian-13/wayuse.config.mjs")
        assert.deepEqual(shipped, sample)
    })
})
