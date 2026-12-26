// samples/redir, which forwards a development server on the host to 127.0.0.1 inside the container.

import assert from "node:assert/strict"
import {describe, it} from "node:test"
import sample from "../../../packages/build/samples/redir/wayuse.config.ts"
import {resolveConfig} from "../config.ts"
import {dockerOf} from "../config/config-docker.ts"
import {generatedFilesOf} from "../generated-files.ts"

const TITLE = "build/samples/redir.test.ts"

describe(TITLE, () => {
    it("installs redir and forwards port 8787 to host.docker.internal", () => {
        const config = resolveConfig(sample, "wayuse.config.ts")
        const files = generatedFilesOf(config, {docker: dockerOf(sample)})
        assert.match(files["Dockerfile"]!, /\bredir\b/)
        assert.match(files["rootfs/opt/wayuse/service.d/redir-start.sh"]!, /"redir -n :8787 host\.docker\.internal:8787"/)
    })

    // A configuration that imports the sample gets the .mjs, as the package exports it.
    it("ships as .mjs too, with what the .ts has", async () => {
        const {default: shipped} = await import("@wayuse/build/samples/redir/wayuse.config.mjs")
        assert.deepEqual(shipped, sample)
    })
})
