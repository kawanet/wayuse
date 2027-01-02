import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {describe, it} from "node:test"
import serverPkg from "../../packages/server/package.json" with {type: "json"}
import {DEFAULT_CONFIG} from "../server/defaults.ts"
import type {ImageConfig} from "../terminal/image-config.ts"
import {uidConfig} from "../test-utils/build-config.ts"
import {ECDSA_LINE, ED25519_LINE} from "../test-utils/ssh-public-keys.ts"
import {resolveConfig} from "./config.ts"
import {generatedFilesOf} from "./generated-files.ts"
import {APP_PACKAGES, TERMINAL_PACKAGES, rangeOf} from "./npm-package.ts"
import {shellDefaultsOf} from "./shell-env.ts"
import {VERSION} from "./version.ts"

const TITLE = "build/generated-files-image.test.ts"

describe(TITLE, () => {
    it("puts each setting where it takes effect", () => {
        const files = generatedFilesOf(uidConfig)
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
        assert.deepEqual(JSON.parse(files[`rootfs${DEFAULT_CONFIG}`]!), uidConfig)
        assert.deepEqual(JSON.parse(files["rootfs/opt/wayuse/htdocs/console/config.json"]!), {signIn: "/sign-in/?next="})
        assert.match(files["rootfs/opt/wayuse/.gitignore"]!, /^\*$/m)
    })

    it("installs no Node.js for the version none", () => {
        assert.match(generatedFilesOf(uidConfig)["Dockerfile"]!, /nodejs\.org/)
        const none = resolveConfig({node: {version: "none"}}, "wayuse.config.ts")
        assert.doesNotMatch(generatedFilesOf(none)["Dockerfile"]!, /nodejs\.org/)
    })

    it("builds on Ubuntu unless docker.from names another image", () => {
        assert.match(generatedFilesOf(uidConfig)["Dockerfile"]!, /^FROM ubuntu:26\.04$/m)
        const docker = {from: "debian:trixie", ports: []}
        assert.match(generatedFilesOf(uidConfig, {docker})["Dockerfile"]!, /^FROM debian:trixie$/m)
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

    it("leaves sway out of an image without a screen, and what only a screen needs", () => {
        const files = generatedFilesOf(resolveConfig({screen: {outputs: 0}}, "wayuse.config.ts"))
        assert.doesNotMatch(files["Dockerfile"]!, /sway|wayvnc|grim|wl-clipboard|dbus|WAYLAND/i)
        assert.match(files["Dockerfile"]!, /^ENV XDG_RUNTIME_DIR=/m)
        assert.deepEqual(Object.keys(files).filter(path => /sway|wayvnc/.test(path)), [])
    })

    it("installs Firefox from Mozilla, and only in an image with it", () => {
        const dockerfile = generatedFilesOf(resolveConfig({apps: {firefox: {}}}, "wayuse.config.ts"))["Dockerfile"]!
        assert.match(dockerfile, /packages\.mozilla\.org\/apt mozilla main/)
        assert.match(dockerfile, /Pin: origin packages\.mozilla\.org/)
        assert.match(dockerfile, / firefox$/m)
        assert.doesNotMatch(generatedFilesOf(resolveConfig({}, "wayuse.config.ts"))["Dockerfile"]!, /mozilla|firefox/)
    })

    it("writes the policies of Firefox where it reads them, and only in an image with it", () => {
        const name = "rootfs/etc/firefox/policies/policies.json"
        const firefox = {policies: {DisableTelemetry: true}}
        assert.deepEqual(JSON.parse(generatedFilesOf(resolveConfig({apps: {firefox}}, "wayuse.config.ts"))[name]!), firefox)
        assert.equal(generatedFilesOf(resolveConfig({}, "wayuse.config.ts"))[name], undefined)
    })

    it("spaces the outputs apart for the widest screen", () => {
        const sway = generatedFilesOf(resolveConfig({screen: {maxWidth: 2560}}, "wayuse.config.ts"))["rootfs/opt/wayuse/config/sway.conf"]!
        assert.match(sway, /^output HEADLESS-2 position 3072 0$/m)
        assert.match(sway, /^output HEADLESS-8 position 21504 0$/m)
    })

    it("gives sway the background color", () => {
        const sway = generatedFilesOf(resolveConfig({screen: {bgColor: "#16297C"}}, "wayuse.config.ts"))["rootfs/opt/wayuse/config/sway.conf"]!
        assert.match(sway, /^output \* bg #16297C solid_color$/m)
    })

    it("gives sway and wayvnc the number of screens, below what the container is given", () => {
        const files = generatedFilesOf(resolveConfig({screen: {outputs: 3}}, "wayuse.config.ts"))
        for (const name of ["sway-start.sh", "wayvnc-start.sh"]) {
            assert.match(files[`rootfs/opt/wayuse/service.d/${name}`]!, /^export WAYUSE_SCREEN_OUTPUTS=\$\{WAYUSE_SCREEN_OUTPUTS:-"3"\}$/m, name)
        }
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

    it("takes any patch of the build's minor for a wayuse package", () => {
        assert.equal(rangeOf("0.3.0"), "^0.3")
        assert.equal(rangeOf("0.3.5"), "^0.3")
        assert.equal(rangeOf("1.20.3"), "^1.20")
    })

    it("puts the wayuse command of the image on the PATH", () => {
        const dockerfile = generatedFilesOf(uidConfig)["Dockerfile"]!
        assert.match(dockerfile, /^RUN ln -s \/opt\/wayuse\/node_modules\/\.bin\/wayuse \/usr\/local\/bin\/$/m)
        assert.ok(dockerfile.indexOf("RUN npm install") < dockerfile.indexOf("RUN ln -s /opt/wayuse/node_modules"))
    })

    it("installs what the server needs for Chrome beside the server", () => {
        const files = generatedFilesOf(uidConfig)
        assert.deepEqual(JSON.parse(files["rootfs/opt/wayuse/package.json"]!).dependencies, {"@wayuse/server": rangeOf(VERSION), "html-slim": serverPkg.peerDependencies["html-slim"], "wayuse": rangeOf(VERSION)})
    })

    it("installs OpenSSH and prepares a persistent host key only for SSH", () => {
        const script = "rootfs/opt/wayuse/prestart.d/ssh-host-key.sh"
        const without = generatedFilesOf(uidConfig)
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
        const dependenciesOf = (uidConfig: ImageConfig) => JSON.parse(generatedFilesOf(uidConfig)["rootfs/opt/wayuse/package.json"]!).dependencies
        for (const terminal of [{exec: {}}, {run: {check: {command: "true"}}}]) {
            assert.equal(dependenciesOf(resolveConfig({terminal}, "wayuse.config.ts"))["node-pty"], serverPkg.peerDependencies["node-pty"])
        }
        assert.equal(dependenciesOf(resolveConfig({terminal: {}}, "wayuse.config.ts"))["node-pty"], undefined)
        assert.deepEqual(dependenciesOf(resolveConfig({}, "wayuse.config.ts")), {"@wayuse/server": rangeOf(VERSION), "wayuse": rangeOf(VERSION)})
    })

    // @wayuse/build does not depend on the server, so nothing but this test holds the two lists of names together.
    it("names for the applications and the terminal exactly the server's optional peers, at the same ranges", () => {
        assert.deepEqual(Object.assign({}, ...Object.values(APP_PACKAGES), TERMINAL_PACKAGES), serverPkg.peerDependencies)
        assert.deepEqual(Object.keys(serverPkg.peerDependenciesMeta), Object.keys(serverPkg.peerDependencies))
        for (const meta of Object.values(serverPkg.peerDependenciesMeta)) assert.deepEqual(meta, {optional: true})
    })

    // A settings-only change must rebuild nothing above the COPY.
    it("copies the settings after every install", () => {
        const dockerfile = generatedFilesOf(uidConfig)["Dockerfile"]!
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
        const dockerfile = generatedFilesOf(uidConfig)["Dockerfile"]!
        assert.match(dockerfile, /^    chmod go-w \/etc \/etc\/xdg \/opt && \\\n    find \/opt\/wayuse \/etc\/xdg\/wayuse ! -type l -perm \/go\+w -exec chmod go-w \{\} \+$/m)
        assert.ok(dockerfile.indexOf("\nCOPY rootfs/ /\n") < dockerfile.indexOf("\n    chmod go-w /etc /etc/xdg /opt"))
    })

    it("makes the scripts executable in the image, whatever mode they came with", () => {
        const dockerfile = generatedFilesOf(uidConfig)["Dockerfile"]!
        assert.match(dockerfile, /^COPY rootfs\/ \/\nRUN chmod a\+rx \/opt\/wayuse\/bin\/\*\.sh && \\$/m)
        assert.ok(dockerfile.indexOf("RUN chmod a+rx") < dockerfile.indexOf("\nUSER wayuse\n"))
    })

    it("puts the commands of the user's home on the PATH, ahead of the image's own", () => {
        const dockerfile = generatedFilesOf(uidConfig)["Dockerfile"]!
        assert.match(dockerfile, /^ENV PATH=\/home\/wayuse\/\.local\/bin:\$PATH$/m)
    })

    it("starts in docker.workspaceFolder, or else in the home", () => {
        assert.match(generatedFilesOf(uidConfig)["Dockerfile"]!, /^USER wayuse\nWORKDIR \/home\/wayuse$/m)
        const docker = {ports: [], workspaceFolder: "/workspaces/myproject"}
        assert.match(generatedFilesOf(uidConfig, {docker})["Dockerfile"]!, /^USER wayuse\nWORKDIR \/workspaces\/myproject$/m)
    })

    it("has a UTF-8 locale unless the image it builds on has one", () => {
        const dockerfile = generatedFilesOf(uidConfig)["Dockerfile"]!
        assert.match(dockerfile, /^ARG LANG\nENV LANG=\$\{LANG:-C\.UTF-8\}$/m)
    })

    it("sets docker.env after the variables of its own, with every character as it is", () => {
        assert.equal(generatedFilesOf(uidConfig, {docker: {ports: [], env: {}}})["Dockerfile"], generatedFilesOf(uidConfig)["Dockerfile"])
        const docker = {ports: [], env: {EDITOR: "vim", LANG: "ja_JP.UTF-8", TEXT: "it's \"$(date)\" `id` \\"}}
        const lines = generatedFilesOf(uidConfig, {docker})["Dockerfile"]!.split("\n")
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

    // The image leaves the directories empty, so nothing but this test holds the two sides together.
    it("makes the directories a project drops its own scripts into, and looks in each of them", () => {
        const start = readFileSync(new URL("../../packages/build/rootfs/opt/wayuse/bin/container-start.sh", import.meta.url), "utf8")
        const made = generatedFilesOf(uidConfig)["Dockerfile"]!.match(/^RUN install -d (\/etc\/.+)$/m)![1]!.split(" ")
        assert.deepEqual(made, ["/etc/xdg/wayuse/environment.d", "/etc/xdg/wayuse/prestart.d", "/etc/xdg/wayuse/poststart.d", "/etc/xdg/wayuse/service.d"])
        for (const dir of made) assert.ok(start.includes(`${dir.replace("/etc/xdg/", "/opt/")}/*.sh ${dir}/*.sh`), dir)
    })
})
