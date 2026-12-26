// samples/opencode, which publishes the port of opencode to the host, for a browser there.

import assert from "node:assert/strict"
import {describe, it} from "node:test"
import sample from "../../../packages/build/samples/opencode/wayuse.config.ts"
import {resolveConfig} from "../config.ts"
import {dockerOf} from "../config/config-docker.ts"
import {generatedFilesOf} from "../generated-files.ts"

const TITLE = "build/samples/opencode.test.ts"

describe(TITLE, () => {
    it("starts opencode, and publishes port 4096 of the host through redir", () => {
        const config = resolveConfig(sample, "wayuse.config.ts")
        const files = generatedFilesOf(config, {docker: dockerOf(sample)})
        assert.ok(files["rootfs/opt/wayuse/service.d/opencode-start.sh"])
        assert.match(files["rootfs/opt/wayuse/service.d/redir-start.sh"]!, /"redir -n :14096 127\.0\.0\.1:4096"/)
        assert.match(files["compose.yml"]!, /^ {6}- "127\.0\.0\.1:4096:14096"$/m)
    })

    // A configuration that imports the sample gets the .mjs, as the package exports it.
    it("ships as .mjs too, with what the .ts has", async () => {
        const {default: shipped} = await import("@wayuse/build/samples/opencode/wayuse.config.mjs")
        assert.deepEqual(shipped, sample)
    })
})
