import assert from "node:assert/strict"
import {describe, it} from "node:test"
import {DEFAULT_OPENCODE_ORIGIN, OPENCODE_PASSWORD_FILE, VSCODE_TOKEN_FILE} from "../server/defaults.ts"
import {resolveConfig} from "./config.ts"
import {generatedFilesOf} from "./generated-files.ts"

const TITLE = "build/app-start-scripts.test.ts"

describe(TITLE, () => {
    const config = resolveConfig({apps: {chrome: {}}}, "wayuse.config.ts")

    it("gives Chrome the address of the session bus", () => {
        const chrome = generatedFilesOf(config)["rootfs/opt/wayuse/service.d/chrome-start.sh"]!
        assert.match(chrome, /^export DBUS_SESSION_BUS_ADDRESS="unix:path=\$XDG_RUNTIME_DIR\/bus"$/m)
    })

    it("has Chrome draw WebGL on the CPU, without putting the rest of the page through that driver", () => {
        const chrome = generatedFilesOf(config)["rootfs/opt/wayuse/service.d/chrome-start.sh"]!
        assert.match(chrome, /^ {4}--enable-unsafe-swiftshader \\\n {4}--use-angle=swiftshader \\\n {4}--disable-gpu-compositing \\$/m)
        // The space tells the flag that leaves WebGL out from --disable-gpu-compositing, which keeps it.
        assert.doesNotMatch(chrome, /--disable-gpu /)
    })

    it("bakes the User-Agent into Chrome's start script, for no variable to change it", () => {
        const agent = "Test/1.0 (X11; rv:1.0) +http://example.test/?q=1#top $HOME \"x\" `id` \\"
        const chrome = generatedFilesOf(resolveConfig({apps: {chrome: {userAgent: agent}}}, "wayuse.config.ts"))["rootfs/opt/wayuse/service.d/chrome-start.sh"]!
        assert.ok(chrome.endsWith("    --disable-dev-shm-usage \\\n    --user-agent=\"Test/1.0 (X11; rv:1.0) +http://example.test/?q=1#top \\$HOME \\\"x\\\" \\`id\\` \\\\\"\n"))

        const own = generatedFilesOf(resolveConfig({apps: {chrome: {}}}, "wayuse.config.ts"))["rootfs/opt/wayuse/service.d/chrome-start.sh"]!
        assert.ok(own.endsWith("    --disable-dev-shm-usage \\\n    \n"))
    })

    it("installs redir and keeps it running, with a line for each port in its start script", () => {
        const files = generatedFilesOf(resolveConfig({apps: {redir: {ports: {9223: "127.0.0.1:9222", 18081: "host.docker.internal:18081"}}}}, "wayuse.config.ts"))
        const dockerfile = files["Dockerfile"]!
        assert.match(dockerfile, /\n {8}redir\n/)
        const start = files["rootfs/opt/wayuse/service.d/redir-start.sh"]
        assert.ok(start, "the service directory holds it")
        assert.match(start, /^exec \/opt\/wayuse\/bin\/supervise\.sh \\\n {4}"redir -n :9223 127\.0\.0\.1:9222" \\\n {4}"redir -n :18081 host\.docker\.internal:18081"\n$/m)
    })

    it("installs opencode at its first start, on loopback alone, and only in an image with it", () => {
        const name = "rootfs/opt/wayuse/service.d/opencode-start.sh"
        const files = generatedFilesOf(resolveConfig({apps: {opencode: {}}}, "wayuse.config.ts"))
        assert.match(files[name]!, /^\[ -x "\$opencode" \] \|\| curl /m)
        assert.match(files[name]!, /^exec "\$opencode" serve --hostname 127\.0\.0\.1 /m)
        // Where the server looks for both.
        assert.ok(files[name]!.includes(` --port ${new URL(DEFAULT_OPENCODE_ORIGIN).port} `))
        assert.ok(files[name]!.includes(`\npassword=$XDG_RUNTIME_DIR/${OPENCODE_PASSWORD_FILE}\n`))
        assert.ok(files[name]!.endsWith(" --print-logs --log-level warn\n"))
        // The home is a volume, which would hide what the image has there.
        assert.doesNotMatch(files["Dockerfile"]!, /opencode/)
        assert.equal(generatedFilesOf(resolveConfig({}, "wayuse.config.ts"))[name], undefined)
    })

    it("installs VS Code in the image, starts it on loopback alone, and only in an image with it", () => {
        const name = "rootfs/opt/wayuse/service.d/vscode-start.sh"
        const files = generatedFilesOf(resolveConfig({apps: {vscode: {}}}, "wayuse.config.ts"))
        assert.match(files["Dockerfile"]!, /^ {4}curl .*\/server-linux-\$\{ARCH\}-web\/stable" \| tar zxf - --strip-components=1 -C \/opt\/vscode-server && \\$/m)
        assert.match(files["Dockerfile"]!, /^ {4}sed -i '\/"nlsCoreBaseUrl":\/d' \/opt\/vscode-server\/product\.json$/m)
        assert.match(files[name]!, /^exec \/opt\/vscode-server\/bin\/code-server \\\n {4}--host 127\.0\.0\.1 \\\n/m)
        assert.ok(files[name]!.includes(`\ntoken=$XDG_RUNTIME_DIR/${VSCODE_TOKEN_FILE}\n`))
        assert.ok(files[name]!.includes(' --connection-token-file "$token" '))
        assert.ok(files[name]!.endsWith(' > >(grep --line-buffered -v "tkn=")\n'))
        const without = generatedFilesOf(resolveConfig({}, "wayuse.config.ts"))
        assert.doesNotMatch(without["Dockerfile"]!, /vscode/)
        assert.equal(without[name], undefined)
    })
})
