import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {mkdtemp, readFile, readdir, rm, stat} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {describe, it} from "node:test"
import {DEFAULT_CONFIG, DEFAULT_OPENCODE_ORIGIN, OPENCODE_PASSWORD_FILE, VSCODE_TOKEN_FILE} from "../server/defaults.ts"
import type {ImageConfig} from "../terminal/image-config.ts"
import {ECDSA_LINE, ED25519_LINE} from "../test-utils/ssh-public-keys.ts"
import {resolveConfig} from "./config.ts"
import {generatedFilesOf, writeBuildDir} from "./files.ts"
import {APP_PACKAGES, TERMINAL_PACKAGES, rangeOf} from "./npm-package.ts"
import {shellDefaultsOf} from "./shell-env.ts"
import {VERSION} from "./version.ts"

const TITLE = "build/files-image.test.ts"

describe(TITLE, () => {
    const config = resolveConfig({
        node: {version: "24.11.1"},
        apps: {chrome: {channel: "beta", env: {LANGUAGE: "ja"}, policies: {AutoplayAllowlist: ["https://www.youtube.com"]}}},
        timezone: "Asia/Tokyo",
        user: {uid: 2000},
        screen: {width: 1920, height: 1080},
        packages: ["fonts-noto-cjk"],
        console: {signIn: "/sign-in/?next="},
    }, "wayuse.config.ts")

    it("puts each setting where it takes effect", () => {
        const files = generatedFilesOf(config)
        const dockerfile = files["Dockerfile"]!
        assert.match(dockerfile, /node-v24\.11\.1-linux-/)
        assert.match(dockerfile, /google-chrome-beta_current_/)
        assert.match(dockerfile, /zoneinfo\/Asia\/Tokyo \/etc\/localtime/)
        assert.match(dockerfile, / useradd -m -u 2000 -s \/bin\/bash wayuse$/m)
        assert.match(dockerfile, /\n {8}fonts-noto-cjk\n/)
        // No setting reaches the command: the container reads its own directories for what to run.
        assert.match(dockerfile, /^CMD \["\/opt\/wayuse\/bin\/container-start\.sh"\]\n$/m)
        assert.match(files["rootfs/opt/wayuse/config/sway.conf"]!, /^output \* resolution 1920x1080$/m)
        assert.match(files["rootfs/opt/wayuse/config/sway.conf"]!, /^output HEADLESS-2 position 2432 0$/m)
        assert.match(files["rootfs/opt/wayuse/config/sway.conf"]!, /^for_window \[all\] floating enable$/m)
        assert.match(files["rootfs/opt/wayuse/config/sway.conf"]!, /^xwayland disable$/m)
        assert.match(files["rootfs/opt/wayuse/service.d/chrome-start.sh"]!, /^export LANGUAGE=\$\{LANGUAGE:-"ja"\}$/m)
        assert.deepEqual(JSON.parse(files["rootfs/etc/opt/chrome/policies/managed/wayuse.json"]!), {AutoplayAllowlist: ["https://www.youtube.com"]})
        // Where the server reads it by default.
        assert.deepEqual(JSON.parse(files[`rootfs${DEFAULT_CONFIG}`]!), config)
        assert.deepEqual(JSON.parse(files["rootfs/opt/wayuse/htdocs/console/config.json"]!), {signIn: "/sign-in/?next="})
        assert.match(files["rootfs/opt/wayuse/.gitignore"]!, /^\*$/m)
    })

    it("installs no Node.js for the version none", () => {
        assert.match(generatedFilesOf(config)["Dockerfile"]!, /nodejs\.org/)
        const none = resolveConfig({node: {version: "none"}}, "wayuse.config.ts")
        assert.doesNotMatch(generatedFilesOf(none)["Dockerfile"]!, /nodejs\.org/)
    })

    it("builds on Ubuntu unless docker.from names another image", () => {
        assert.match(generatedFilesOf(config)["Dockerfile"]!, /^FROM ubuntu:26\.04$/m)
        const docker = {from: "debian:trixie", ports: []}
        assert.match(generatedFilesOf(config, {docker})["Dockerfile"]!, /^FROM debian:trixie$/m)
    })

    it("leaves Chrome out of an image without it, and what only Chrome needs", () => {
        const files = generatedFilesOf(resolveConfig({}, "wayuse.config.ts"))
        assert.doesNotMatch(files["Dockerfile"]!, /chrome/)
        assert.equal(files["rootfs/opt/wayuse/service.d/chrome-start.sh"], undefined)
        assert.equal(files["rootfs/opt/wayuse/service.d/redir-start.sh"], undefined)
        assert.equal(files["rootfs/etc/opt/chrome/policies/managed/wayuse.json"], undefined)
        assert.equal(files["rootfs/opt/wayuse/htdocs/console/config.json"], "{}\n")
        assert.deepEqual(JSON.parse(files["rootfs/opt/wayuse/package.json"]!).dependencies, {"@wayuse/server": rangeOf(VERSION), "wayuse": rangeOf(VERSION)})
    })

    it("spaces the outputs apart for the widest screen", () => {
        const sway = generatedFilesOf(resolveConfig({screen: {maxWidth: 2560}}, "wayuse.config.ts"))["rootfs/opt/wayuse/config/sway.conf"]!
        assert.match(sway, /^output HEADLESS-2 position 3072 0$/m)
        assert.match(sway, /^output HEADLESS-8 position 21504 0$/m)
    })

    it("gives sway and wayvnc the number of screens, below what the container is given", () => {
        const files = generatedFilesOf(resolveConfig({screen: {outputs: 3}}, "wayuse.config.ts"))
        for (const name of ["sway-start.sh", "wayvnc-start.sh"]) {
            assert.match(files[`rootfs/opt/wayuse/service.d/${name}`]!, /^export WAYUSE_SCREEN_OUTPUTS=\$\{WAYUSE_SCREEN_OUTPUTS:-"3"\}$/m, name)
        }
    })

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

    it("names the configuration to edit in the headers", () => {
        const files = generatedFilesOf(resolveConfig({}, "chrome.config.ts"))
        assert.match(files["Dockerfile"]!, /^# Generated by .*\. Edit chrome\.config\.ts and build again\.\n/)
        assert.match(files["rootfs/opt/wayuse/config/sway.conf"]!, /^# Generated by .*\. Edit chrome\.config\.ts and build again\.\n/)
        assert.match(files["rootfs/opt/wayuse/service.d/sway-start.sh"]!, /^#!\/bin\/bash\n# Generated by .*\. Edit chrome\.config\.ts and build again\.\n/)
    })

    // A missing backslash, or one after the last package, makes a Dockerfile that does not build.
    it("continues the line after every package but the last", () => {
        const dockerfile = generatedFilesOf(resolveConfig({packages: ["fonts-noto-cjk", "fonts-noto-core"]}, "wayuse.config.ts"))["Dockerfile"]!
        assert.match(dockerfile, /--no-install-recommends \\\n {8}fonts-noto-cjk \\\n {8}fonts-noto-core\n\n/)
    })

    it("sorts the packages, each of them once", () => {
        const dockerfile = generatedFilesOf(resolveConfig({packages: ["fonts-noto-core", "fonts-noto-cjk", "fonts-noto-core"]}, "wayuse.config.ts"))["Dockerfile"]!
        assert.match(dockerfile, /--no-install-recommends \\\n {8}fonts-noto-cjk \\\n {8}fonts-noto-core\n\n/)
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
        // Where the server looks for it.
        assert.ok(files[name]!.includes(`\ntoken=$XDG_RUNTIME_DIR/${VSCODE_TOKEN_FILE}\n`))
        assert.ok(files[name]!.includes(' --connection-token-file "$token" '))
        assert.ok(files[name]!.endsWith(' > >(grep --line-buffered -v "tkn=")\n'))
        const without = generatedFilesOf(resolveConfig({}, "wayuse.config.ts"))
        assert.doesNotMatch(without["Dockerfile"]!, /vscode/)
        assert.equal(without[name], undefined)
    })

    it("takes any patch of the build's minor for a wayuse package", () => {
        assert.equal(rangeOf("0.3.0"), "^0.3")
        assert.equal(rangeOf("0.3.5"), "^0.3")
        assert.equal(rangeOf("1.20.3"), "^1.20")
    })

    it("puts the wayuse command of the image on the PATH", () => {
        const dockerfile = generatedFilesOf(config)["Dockerfile"]!
        assert.match(dockerfile, /^RUN ln -s \/opt\/wayuse\/node_modules\/\.bin\/wayuse \/usr\/local\/bin\/$/m)
        assert.ok(dockerfile.indexOf("RUN npm install") < dockerfile.indexOf("RUN ln -s /opt/wayuse/node_modules"))
    })

    it("installs what the server needs for Chrome beside the server", () => {
        const files = generatedFilesOf(config)
        assert.deepEqual(JSON.parse(files["rootfs/opt/wayuse/package.json"]!).dependencies, {"@wayuse/server": rangeOf(VERSION), "html-slim": "^0.5.0", "wayuse": rangeOf(VERSION)})
    })

    it("installs OpenSSH and prepares a persistent host key only for SSH", () => {
        const script = "rootfs/opt/wayuse/prestart.d/ssh-host-key.sh"
        const without = generatedFilesOf(config)
        assert.equal(without[script], undefined)
        assert.doesNotMatch(without["Dockerfile"]!, /openssh-server/)

        const files = generatedFilesOf(resolveConfig({terminal: {ssh: {}}}, "wayuse.config.ts"))
        assert.match(files["Dockerfile"]!, /openssh-server && \\\n    rm -f \/etc\/ssh\/ssh_host_\*_key\*/)
        assert.doesNotMatch(files["rootfs/opt/wayuse/package.json"]!, /node-pty/)
        assert.match(files[script]!, /ssh-keygen -q -t ed25519/)
        assert.match(files[script]!, /if \[ ! -f "\$key" \]/)
    })

    it("writes the keys of SSH to a file of the image", () => {
        const file = "rootfs/opt/wayuse/config/authorized_keys"
        assert.equal(generatedFilesOf(resolveConfig({terminal: {ssh: {}}}, "wayuse.config.ts"))[file], undefined)

        const files = generatedFilesOf(resolveConfig({terminal: {ssh: {authorizedKeys: [`${ED25519_LINE}\n${ECDSA_LINE}`]}}}, "wayuse.config.ts"))
        assert.equal(files[file], `${ED25519_LINE}\n${ECDSA_LINE}\n`)
    })

    it("installs node-pty for exec or named commands", () => {
        const dependenciesOf = (config: ImageConfig) => JSON.parse(generatedFilesOf(config)["rootfs/opt/wayuse/package.json"]!).dependencies
        for (const terminal of [{exec: {}}, {run: {check: {command: "true"}}}]) {
            assert.equal(dependenciesOf(resolveConfig({terminal}, "wayuse.config.ts"))["node-pty"], "1.2.0-beta.19")
        }
        assert.equal(dependenciesOf(resolveConfig({terminal: {}}, "wayuse.config.ts"))["node-pty"], undefined)
        assert.deepEqual(dependenciesOf(resolveConfig({}, "wayuse.config.ts")), {"@wayuse/server": rangeOf(VERSION), "wayuse": rangeOf(VERSION)})
    })

    // @wayuse/build does not depend on the server, so nothing but this test holds the two lists together.
    it("names for the applications and the terminal exactly the server's optional peers, at the same ranges", () => {
        const server = JSON.parse(readFileSync(new URL("../../packages/server/package.json", import.meta.url), "utf8"))
        assert.deepEqual(Object.assign({}, ...Object.values(APP_PACKAGES), TERMINAL_PACKAGES), server.peerDependencies)
        assert.deepEqual(Object.keys(server.peerDependenciesMeta), Object.keys(server.peerDependencies))
        for (const meta of Object.values(server.peerDependenciesMeta)) assert.deepEqual(meta, {optional: true})
    })

    // A settings-only change must rebuild nothing above the COPY.
    it("copies the settings after every install", () => {
        const dockerfile = generatedFilesOf(config)["Dockerfile"]!
        const copy = dockerfile.indexOf("COPY rootfs/")
        assert.ok(copy > dockerfile.lastIndexOf("apt-get install"))
    })

    // The default version of Node.js is the one of the host, which changes more often than the packages.
    it("installs Node.js after every apt layer", () => {
        const dockerfile = generatedFilesOf(resolveConfig({apps: {redir: {ports: {9223: "127.0.0.1:9222"}}}, user: {sudo: true}}, "wayuse.config.ts"))["Dockerfile"]!
        assert.ok(dockerfile.lastIndexOf("apt-get install") < dockerfile.indexOf("nodejs.org"))
    })

    // sshd refuses a key file below a directory that a group can write, as a umask of 002 on the build host makes.
    it("removes the write modes of a group and others from the paths of wayuse after the copy", () => {
        const dockerfile = generatedFilesOf(config)["Dockerfile"]!
        assert.match(dockerfile, /^    chmod go-w \/etc \/opt && \\\n    chmod -R go-w \/opt\/wayuse && \\\n    if \[ -d \/etc\/wayuse \]; then chmod -R go-w \/etc\/wayuse; fi$/m)
        assert.ok(dockerfile.indexOf("\nCOPY rootfs/ /\n") < dockerfile.indexOf("\n    chmod go-w /etc /opt"))
    })

    it("makes the scripts executable in the image, whatever mode they came with", () => {
        const dockerfile = generatedFilesOf(config)["Dockerfile"]!
        assert.match(dockerfile, /^COPY rootfs\/ \/\nRUN chmod a\+rx \/opt\/wayuse\/bin\/\*\.sh && \\$/m)
        assert.ok(dockerfile.indexOf("RUN chmod a+rx") < dockerfile.indexOf("\nUSER wayuse\n"))
    })

    it("puts the commands of the user's home on the PATH, ahead of the image's own", () => {
        const dockerfile = generatedFilesOf(config)["Dockerfile"]!
        assert.match(dockerfile, /^ENV PATH=\/home\/wayuse\/\.local\/bin:\$PATH$/m)
    })

    it("starts in docker.workspaceFolder, or else in the home", () => {
        assert.match(generatedFilesOf(config)["Dockerfile"]!, /^USER wayuse\nWORKDIR \/home\/wayuse$/m)
        const docker = {ports: [], workspaceFolder: "/workspaces/myproject"}
        assert.match(generatedFilesOf(config, {docker})["Dockerfile"]!, /^USER wayuse\nWORKDIR \/workspaces\/myproject$/m)
    })

    it("has a UTF-8 locale unless the image it builds on has one", () => {
        const dockerfile = generatedFilesOf(config)["Dockerfile"]!
        assert.match(dockerfile, /^ARG LANG\nENV LANG=\$\{LANG:-C\.UTF-8\}$/m)
    })

    it("sets docker.env after the variables of its own, with every character as it is", () => {
        assert.equal(generatedFilesOf(config, {docker: {ports: [], env: {}}})["Dockerfile"], generatedFilesOf(config)["Dockerfile"])
        const docker = {ports: [], env: {EDITOR: "vim", LANG: "ja_JP.UTF-8", TEXT: "it's \"$(date)\" `id` \\"}}
        const lines = generatedFilesOf(config, {docker})["Dockerfile"]!.split("\n")
        const first = lines.indexOf(`ENV EDITOR="vim"`)
        assert.ok(first > lines.indexOf("ENV LANG=${LANG:-C.UTF-8}"))
        assert.deepEqual(lines.slice(first, first + 3), [`ENV EDITOR="vim"`, `ENV LANG="ja_JP.UTF-8"`, `ENV TEXT="it's \\"\\$(date)\\" \`id\` \\\\"`])
    })

    it("names the user and its home after user.name, and leaves the directories of wayuse as they are", () => {
        const named = resolveConfig({user: {name: "alice", uid: 2000, sudo: true}}, "wayuse.config.ts")
        const files = generatedFilesOf(named)
        const dockerfile = files["Dockerfile"]!
        const steps = [
            `RUN [ "$(id -u alice 2> /dev/null || echo 2000)" = 2000 ]`,
            `RUN [ "$(id -nu 2000 2> /dev/null || echo alice)" = "alice" ] || userdel -r "$(id -nu 2000)"`,
            `RUN id -u alice > /dev/null 2>&1 || useradd -m -u 2000 -s /bin/bash alice`,
        ]
        assert.ok(dockerfile.includes(`\n\n${steps.join("\n")}\n\n`))
        assert.match(dockerfile, /^ {4}usermod -aG wayusers alice && \\$/m)
        assert.match(dockerfile, /^RUN echo "alice ALL=\(ALL\) NOPASSWD:ALL" > \/etc\/sudoers\.d\/wayuse && \\$/m)
        assert.match(dockerfile, /^USER alice\nWORKDIR \/home\/alice\nENV XDG_RUNTIME_DIR=\/run\/wayuse\/xdg$/m)
        assert.match(dockerfile, /^ENV PATH=\/home\/alice\/\.local\/bin:\$PATH$/m)
        assert.match(files["compose.yml"]!, /^ {6}- "home_alice:\/home\/alice"$/m)
        assert.match(generatedFilesOf(named, {runner: "sh"})["docker-run.sh"]!, /^ {4}-v wayuse_home_alice:\/home\/alice \\$/m)
        assert.equal(JSON.parse(files["rootfs/opt/wayuse/wayuse.config.json"]!).user.name, "alice")
    })

    it("installs sudo and lets wayuse use it with no password, only in an image with user.sudo", () => {
        const without = generatedFilesOf(resolveConfig({terminal: {}}, "wayuse.config.ts"))["Dockerfile"]!
        assert.doesNotMatch(without, /sudo/)

        const dockerfile = generatedFilesOf(resolveConfig({user: {sudo: true}}, "wayuse.config.ts"))["Dockerfile"]!
        assert.match(dockerfile, /^ {8}sudo$/m)
        assert.match(dockerfile, /^RUN echo "wayuse ALL=\(ALL\) NOPASSWD:ALL" > \/etc\/sudoers\.d\/wayuse && \\\n    chmod 440 \/etc\/sudoers\.d\/wayuse$/m)
        assert.match(dockerfile, /useradd[\s\S]*\/etc\/sudoers\.d\/wayuse/)
    })

    it("quotes an environment value so that the shell runs none of it", () => {
        assert.equal(shellDefaultsOf({A: "it's \"$(date)\" `id` \\"}), "export A=${A:-\"it's \\\"\\$(date)\\\" \\`id\\` \\\\\"}\n")
    })

    it("starts the container by scripts the image has", async () => {
        const outdir = await mkdtemp(join(tmpdir(), "wayuse-"))
        try {
            await writeBuildDir(config, outdir)
            const dockerfile = await readFile(join(outdir, "Dockerfile"), "utf8")
            const scripts = JSON.parse(dockerfile.match(/^CMD (.+)$/m)![1]!) as string[]
            for (const script of scripts) {
                assert.equal((await stat(join(outdir, "rootfs", script))).mode & 0o111, 0o111, script)
            }
        } finally {
            await rm(outdir, {recursive: true, force: true})
        }
    })

    it("holds one script per service, and writes the directory anew for the settings it is given", async () => {
        const outdir = await mkdtemp(join(tmpdir(), "wayuse-"))
        const servicesOf = async () => (await readdir(join(outdir, "rootfs/opt/wayuse/service.d"))).sort()
        try {
            await writeBuildDir(config, outdir)
            assert.deepEqual(await servicesOf(), ["chrome-start.sh", "dbus-start.sh", "server-start.sh", "sway-start.sh", "wayvnc-start.sh"])

            await writeBuildDir(resolveConfig({}, "wayuse.config.ts"), outdir)
            assert.deepEqual(await servicesOf(), ["dbus-start.sh", "server-start.sh", "sway-start.sh", "wayvnc-start.sh"])
        } finally {
            await rm(outdir, {recursive: true, force: true})
        }
    })

    // The image leaves the directories empty, so nothing but this test holds the two sides together.
    it("makes the directories a project drops its own scripts into, and looks in each of them", () => {
        const start = readFileSync(new URL("../../packages/build/assets/rootfs/opt/wayuse/bin/container-start.sh", import.meta.url), "utf8")
        const made = generatedFilesOf(config)["Dockerfile"]!.match(/^RUN install -d (\/etc\/.+)$/m)![1]!.split(" ")
        assert.deepEqual(made, ["/etc/wayuse/prestart.d", "/etc/wayuse/poststart.d", "/etc/wayuse/service.d"])
        for (const dir of made) assert.ok(start.includes(`${dir.replace("/etc/", "/opt/")}/*.sh ${dir}/*.sh`), dir)
    })

    // A wayvnc that ends is started again alone, by a supervise.sh of its own.
    it("starts each wayvnc by scripts the image has", async () => {
        const outdir = await mkdtemp(join(tmpdir(), "wayuse-"))
        try {
            await writeBuildDir(config, outdir)
            const start = await readFile(join(outdir, "rootfs/opt/wayuse/service.d/wayvnc-start.sh"), "utf8")
            const scripts = [...new Set(start.match(/\/opt\/wayuse\/bin\/[\w-]+\.sh/g))].sort()
            assert.deepEqual(scripts, ["/opt/wayuse/bin/supervise.sh", "/opt/wayuse/bin/wayvnc-one.sh"])
            for (const script of scripts) {
                assert.equal((await stat(join(outdir, "rootfs", script))).mode & 0o111, 0o111, script)
            }
        } finally {
            await rm(outdir, {recursive: true, force: true})
        }
    })
})
