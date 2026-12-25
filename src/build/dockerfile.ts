import type {WayuseClient} from "wayuse"
import {homeOf, runtimeSetup, sudoSetup, userPathOf, userSetup} from "./dockerfile-user.ts"
import {generatedBy} from "./generated.ts"

type Resolved = WayuseClient.Config

/** What runs the image, which decides the files a build writes beside the Dockerfile. */
export type Runner = "compose" | "sh" | "devcontainer"

export interface BuildOptions {
    /** The values of console.vars, with the defaults among them. Default: the defaults alone. */
    vars?: Record<string, string>
    /** Whether the console's scripts and the packages beside them are made small. Default: true. */
    terser?: boolean
    /** The directory of the configuration, as Docker Compose names its project after it. The scripts name the image and the volume the same way. Default: "wayuse". */
    project?: string
    /** The path from the output directory to the directory of the configuration, for the paths of docker.volumes and docker.mounts. Default: the same directory. */
    projectDir?: string
    /** The path from the folder that an editor opens to the directory of the configuration, for a dev container. Default: the same directory. */
    workspaceDir?: string
    /** output.runner of the configuration, as runnerOf checks it. Default: "compose". */
    runner?: Runner
    /** docker of the configuration, as dockerOf checks it. Default: the port published on this host alone. */
    docker?: DockerOptions
    /** devcontainer of the configuration, as devcontainerOptionsOf checks it. Default: none. */
    devcontainer?: Record<string, unknown>
}

/** How Docker builds the image and runs it. */
export interface DockerOptions {
    /** The image to build on in place of the default. */
    from?: string
    /** The variables of the container, beside those that every image has. */
    env?: Record<string, string>
    /** The ports the host publishes, each as `docker run -p` takes it. */
    ports: string[]
    /** The host name in the container. */
    hostname?: string
    /** "host" for the host name of the host. */
    uts?: "host"
    /** The size of /dev/shm in place of the one for the screens. */
    shmSize?: string
    /** The name of the home volume to share across projects. */
    homeVolume?: string
    /** Where the container has the directory of the configuration, and starts. Default: not there, and it starts in the home. */
    workspaceFolder?: string
    /** Binds of the host, each as `docker run -v` takes it. */
    volumes?: string[]
    /** Binds of the host, each as `docker run --mount` takes it. */
    mounts?: string[]
}

/** The default of docker.from. */
export const DEFAULT_FROM = "ubuntu:26.04"

// The screen itself: sway (headless) served by wayvnc, with grim and wl-clipboard for the server's APIs.
const SCREEN_PACKAGES = ["dbus-daemon", "fontconfig", "grim", "sway", "wayvnc", "wl-clipboard"]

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

// The current stable server of VS Code for the web: the version is whatever Microsoft serves when this layer is built.
const VSCODE_INSTALL = `
RUN ARCH="$(uname -m | sed -e s/x86_64/x64/ -e s/aarch64/arm64/)" && \\
    mkdir /opt/vscode-server && \\
    curl -sSfL "https://update.code.visualstudio.com/latest/server-linux-\${ARCH}-web/stable" | tar zxf - --strip-components=1 -C /opt/vscode-server
`.trim()

// Without this line VS Code loads translated texts that are numbered apart from its own, and shows the wrong ones.
const VSCODE_TEXTS = `
RUN sed -i '/"nlsCoreBaseUrl":/d' /opt/vscode-server/product.json
`.trim()

// Where a project drops scripts of its own for the container to run. The image leaves them empty.
const DROP_IN_DIRS = `
RUN install -d /etc/wayuse/prestart.d /etc/wayuse/poststart.d /etc/wayuse/service.d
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
    `RUN chmod a+rx /opt/wayuse/bin/*.sh && \\
    chmod go-w /etc /opt && \\
    chmod -R go-w /opt/wayuse && \\
    if [ -d /etc/wayuse ]; then chmod -R go-w /etc/wayuse; fi`,
].join("\n")

/** The port the server listens on in the image. */
export const PORT = 9580

// Fixed paths, so that `docker exec` reaches the same sway as the processes started here.
export const RUNTIME_ENV = [
    "XDG_RUNTIME_DIR=/run/wayuse/xdg",
    "WAYLAND_DISPLAY=wayland-1",
    "SWAYSOCK=/run/wayuse/xdg/sway.sock",
]

// Docker warns of LANG without the ARG. A default there would win over the base image.
const runtimeOf = ({user}: Resolved, {docker}: BuildOptions): string => `
EXPOSE ${PORT}
USER ${user.name}
WORKDIR ${docker?.workspaceFolder ?? homeOf(user)}
${RUNTIME_ENV.map(line => `ENV ${line}`).join("\n")}
ENV ${userPathOf(user)}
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
    const {chrome, redir, vscode} = config.apps
    const sudo = config.user.sudo
    const env = options.docker?.env ?? {}

    const steps = [
        headerOf(config, options),
        // What no setting changes comes first, then one layer per setting: Chrome ahead, so no other setting moves its version.
        aptInstall([...BASE_PACKAGES, ...SCREEN_PACKAGES]),
        chrome && chromeInstall(chrome.channel),
        vscode && VSCODE_INSTALL,
        vscode && VSCODE_TEXTS,
        // Debian generates host keys on install. Keep them out of every image layer.
        config.terminal?.ssh && aptInstall(["openssh-server"]) + " && \\\n    rm -f /etc/ssh/ssh_host_*_key*",
        // Ahead of Node.js, so a new version of it installs none of them again.
        config.packages.length > 0 && aptInstall(config.packages),
        // After the packages, so turning it on or off installs none of them again.
        redir && aptInstall(["redir"]),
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
        // After the variables of every image, so that one given here wins.
        Object.keys(env).length > 0 && envSetup(env),
        START,
    ]

    return steps.filter(step => step).join("\n\n") + "\n"
}
