// samples/vscode, which publishes the port of VS Code to the host, for a browser there.

import assert from "node:assert/strict"
import {describe, it} from "node:test"
import sample from "../../../packages/build/samples/vscode/wayuse.config.ts"
import {resolveConfig} from "../config.ts"
import {dockerOf} from "../config/config-docker.ts"
import {generatedFilesOf} from "../generated-files.ts"

const TITLE = "build/samples/vscode.test.ts"

describe(TITLE, () => {
    it("starts VS Code, and publishes port 8000 of the host through redir", () => {
        const config = resolveConfig(sample, "wayuse.config.ts")
        const files = generatedFilesOf(config, {docker: dockerOf(sample)})
        assert.ok(files["rootfs/opt/wayuse/service.d/vscode-start.sh"])
        assert.match(files["rootfs/opt/wayuse/service.d/redir-start.sh"]!, /"redir -n :18000 127\.0\.0\.1:8000"/)
        assert.match(files["compose.yml"]!, /^ {6}- "127\.0\.0\.1:8000:18000"$/m)
    })

    // A configuration that imports the sample gets the .mjs, as the package exports it.
    it("ships as .mjs too, with what the .ts has", async () => {
        const {default: shipped} = await import("@wayuse/build/samples/vscode/wayuse.config.mjs")
        assert.deepEqual(shipped, sample)
    })
})
