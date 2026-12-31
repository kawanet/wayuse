import type {WayuseClient} from "wayuse"
import {hasChrome, hasDesktop, hasFirefox, hasRedir, hasScreen, hasSsh, hasVscode} from "../config/features.ts"
import type {BuildOptions} from "./build-options.ts"
import {homeOf, runtimeSetup, sudoSetup, userPathOf, userSetup} from "./dockerfile-user.ts"
import {generatedBy} from "./generated.ts"

type Resolved = WayuseClient.Config

/** The default of docker.from. */
export const DEFAULT_FROM = "ubuntu:26.04"

// The screen itself: sway (headless) served by wayvnc, with grim and wl-clipboard for the server's APIs.
const SCREEN_PACKAGES = ["dbus-daemon", "fontconfig", "grim", "sway", "wayvnc", "wl-clipboard"]

// apps.desktop: Waybar as the launcher, and what it starts beside the browsers.
const DESKTOP_PACKAGES = ["gnome-terminal", "mousepad", "thunar", "waybar"]

// tini is PID 1 in the image itself, so zombies are reaped even when `docker run` has no --init.
const BASE_PACKAGES = ["ca-certificates", "curl", "procps", "tini", "tzdata", "tzdata-legacy", "xz-utils"]

const headerOf = (config: Resolved, options: BuildOptions): string => `
# ${generatedBy(config)}
FROM ${options.docker?.from ?? DEFAULT_FROM}
`.trim()

// Each apt layer refreshes the index itself: a cached earlier layer may hold one too old to install from.
const aptInstall = (packages: string[]): string => {
    // Sorted, so the same packages in another order would reuse the layer.
    const names = [...new Set(packages)].sort()
    return `
RUN apt-get update && \\
    DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \\
${names.map(name => `        ${name}`).join(" \\\n")}
`.trim()
}

const nodeInstall = (version: string): string => {
    const dir = `/opt/node-v${version}-linux-\${ARCH}`
    return `
RUN ARCH="$(uname -m | sed -e s/x86_64/x64/ -e s/aarch64/arm64/)" && \\
    curl -sSf "https://nodejs.org/dist/v${version}/node-v${version}-linux-\${ARCH}.tar.xz" | tar Jxf - -C /opt && \\
    ln -s "${dir}/bin/node" "${dir}/bin/npm" "${dir}/bin/npx" /usr/local/bin/
`.trim()
}

// The channel's current .deb: the version is whatever Google serves when this layer is built.
const chromeInstall = (channel: string): string => `
RUN curl -sSfo /tmp/chrome.deb "https://dl.google.com/linux/direct/google-chrome-${channel}_current_$(dpkg --print-architecture).deb" && \\
    apt-get update && \\
    DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends /tmp/chrome.deb && \\
    rm -f /tmp/chrome.deb
`.trim()

// Ubuntu has a firefox of a higher version, which only installs the snap. The priority keeps the one of Mozilla.
const FIREFOX_INSTALL = `
RUN curl -sSfo /etc/apt/keyrings/packages.mozilla.org.asc https://packages.mozilla.org/apt/repo-signing-key.gpg && \\
    echo "deb [signed-by=/etc/apt/keyrings/packages.mozilla.org.asc] https://packages.mozilla.org/apt mozilla main" > /etc/apt/sources.list.d/mozilla.list && \\
    printf "Package: *\\nPin: origin packages.mozilla.org\\nPin-Priority: 1000\\n" > /etc/apt/preferences.d/mozilla && \\
    apt-get update && \\
    DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends firefox
`.trim()

// The current stable server of VS Code for the web. With nlsCoreBaseUrl it would load translated texts that are numbered apart from its own.
const VSCODE_INSTALL = `
RUN ARCH="$(uname -m | sed -e s/x86_64/x64/ -e s/aarch64/arm64/)" && \\
    mkdir /opt/vscode-server && \\
    curl -sSfL "https://update.code.visualstudio.com/latest/server-linux-\${ARCH}-web/stable" | tar zxf - --strip-components=1 -C /opt/vscode-server && \\
    sed -i '/"nlsCoreBaseUrl":/d' /opt/vscode-server/product.json
`.trim()

// Where a project drops scripts of its own for the container to run. The image leaves them empty.
const DROP_IN_DIRS = `
RUN install -d /etc/xdg/wayuse/environment.d /etc/xdg/wayuse/prestart.d /etc/xdg/wayuse/poststart.d /etc/xdg/wayuse/service.d
`.trim()

// The build fails on a name tzdata and tzdata-legacy do not have, rather than leaving a dangling link.
const timezoneSetup = (timezone: string): string => `
RUN test -f /usr/share/zoneinfo/${timezone} && \\
    ln -sf /usr/share/zoneinfo/${timezone} /etc/localtime
`.trim()

// Copied ahead of the rest of rootfs/, so a changed setting does not install the packages again.
const NPM_INSTALL = `
COPY rootfs/opt/wayuse/package.json /opt/wayuse/
RUN npm install --prefix /opt/wayuse --omit=dev --no-audit --no-fund && \\
    npm cache clean --force
`.trim()

// The CLI alone goes on the PATH. The other commands of node_modules are the image's own.
const CLI_LINK = `
RUN ln -s /opt/wayuse/node_modules/.bin/wayuse /usr/local/bin/
`.trim()

const ROOTFS_COPY = [
    "COPY rootfs/ /",
    // The modes of a build directory may be lost on the way, as in a zip, and tini then cannot start a script.
    // A umask of 002 makes directories that a group can write, and sshd refuses a key file below them. Only the paths of wayuse change.
    // find passes chmod only those paths, as overlayfs copies every file that chmod touches.
    `RUN chmod a+rx /opt/wayuse/bin/*.sh && \\
    chmod go-w /etc /etc/xdg /opt && \\
    find /opt/wayuse /etc/xdg/wayuse ! -type l -perm /go+w -exec chmod go-w {} +`,
].join("\n")

/** The port the server listens on in the image. */
export const PORT = 9580

// A fixed path, which `docker exec` finds as the processes started here do.
export const RUNTIME_ENV = ["XDG_RUNTIME_DIR=/run/wayuse/xdg"]

// Fixed too, so that `docker exec` reaches the same sway.
export const SCREEN_ENV = ["WAYLAND_DISPLAY=wayland-1", "SWAYSOCK=/run/wayuse/xdg/sway.sock"]

// Has GSettings read the defaults in /etc/glib-2.0/. It is for the whole container, as D-Bus starts gnome-terminal and Waybar does not.
const DESKTOP_ENV = "ENV GSETTINGS_BACKEND=keyfile"

// Docker warns of LANG without the ARG. A default there would win over the base image.
const runtimeOf = (config: Resolved, {docker}: BuildOptions): string => `
EXPOSE ${PORT}
USER ${config.user.name}
WORKDIR ${docker?.workspaceFolder ?? homeOf(config.user)}
${[...RUNTIME_ENV, ...(hasScreen(config) ? SCREEN_ENV : [])].map(line => `ENV ${line}`).join("\n")}
ENV ${userPathOf(config.user)}
# Text is UTF-8, unless the base image says otherwise.
ARG LANG
ENV LANG=\${LANG:-C.UTF-8}
`.trim()

// Unlike in a shell, a backslash ahead of a backquote stays in the value.
const quoteEnv = (value: string): string => `"${value.replace(/[\\$"]/g, "\\$&")}"`

const envSetup = (env: Record<string, string>): string => {
    const lines = Object.entries(env).map(([name, value]) => `ENV ${name}=${quoteEnv(value)}`)
    return ["# From docker.env of the configuration.", ...lines].join("\n")
}

// container-start.sh reads the directories of the image for what to run, so no setting reaches the command.
const START = `
ENTRYPOINT ${JSON.stringify(["/usr/bin/tini", "--"])}
CMD ${JSON.stringify(["/opt/wayuse/bin/container-start.sh"])}
`.trim()

/**
 * The Dockerfile, ordered so that a changed setting rebuilds as few layers as it can.
 */
export const dockerfileOf = (config: Resolved, options: BuildOptions = {}): string => {
    const sudo = config.user.sudo
    // A value of true is not of the image.
    const env = Object.fromEntries(Object.entries(options.docker?.env ?? {}).filter((entry): entry is [string, string] => entry[1] !== true))

    const steps = [
        headerOf(config, options),
        // The base comes first, then one layer per setting: Chrome ahead, so no other setting moves its version.
        aptInstall([...BASE_PACKAGES, ...(hasScreen(config) ? SCREEN_PACKAGES : [])]),
        hasChrome(config) && chromeInstall(config.apps.chrome.channel),
        hasFirefox(config) && FIREFOX_INSTALL,
        hasVscode(config) && VSCODE_INSTALL,
        hasDesktop(config) && aptInstall(DESKTOP_PACKAGES),
        // Debian generates host keys on install. Keep them out of every image layer.
        hasSsh(config) && aptInstall(["openssh-server"]) + " && \\\n    rm -f /etc/ssh/ssh_host_*_key*",
        // Ahead of Node.js, so a new version of it installs none of them again.
        config.packages.length > 0 && aptInstall(config.packages),
        // After the packages, so turning it on or off installs none of them again.
        hasRedir(config) && aptInstall(["redir"]),
        sudo && aptInstall(["sudo"]),
        // "none" leaves Node.js to the image of docker.from.
        config.node.version !== "none" && nodeInstall(config.node.version),
        userSetup(config.user),
        runtimeSetup(config.user),
        DROP_IN_DIRS,
        sudo && sudoSetup(config.user),
        timezoneSetup(config.timezone),
        // Last of the installs: the server's range changes with each version of the build.
        NPM_INSTALL,
        CLI_LINK,
        ROOTFS_COPY,
        runtimeOf(config, options),
        hasDesktop(config) && DESKTOP_ENV,
        // After the variables of every image, so that one given here wins.
        Object.keys(env).length > 0 && envSetup(env),
        START,
    ]

    return steps.filter(step => step).join("\n\n") + "\n"
}
