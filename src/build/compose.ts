// The compose file beside the Dockerfile, for the compose file of a project to include.

import type {WayuseClient} from "wayuse"
import {hasScreen} from "../config/features.ts"
import {MAX_OUTPUTS} from "../screen/outputs.ts"
import type {BuildOptions} from "./build-options.ts"
import {composeMountOf} from "./compose-mount.ts"
import {rebaseFrom, runMountsOf} from "./docker-binds.ts"
import {homeOf} from "./dockerfile-user.ts"
import {PORT} from "./dockerfile.ts"
import {generatedBy} from "./generated.ts"

type Resolved = WayuseClient.Config

/** The service of compose.yml, after which Docker Compose names the image. */
export const SERVICE = "wayuse"

/**
 * The project's name as Docker Compose makes it of a directory's: lower case, with the other characters left out.
 */
export const projectOf = (dir: string): string => dir.toLowerCase().replace(/[^a-z0-9_-]/g, "").replace(/^[_-]+/, "") || SERVICE

const volumeKeyOf = (config: Resolved): string => `home_${config.user.name}`

// Pin the name at build time so all runners share the home even with a different Compose project.
export const homeVolumeOf = (config: Resolved, options: BuildOptions): string =>
    options.docker?.homeVolume ?? `${projectOf(options.project ?? SERVICE)}_${volumeKeyOf(config)}`

// Two buffers of 4 bytes a pixel for a screen at its largest, and half as much again for room.
const SHM_BYTES_PER_PIXEL = 12

// A round size reads as the estimate it is.
const SHM_STEP_MIB = 100

/** The size of /dev/shm, where sway keeps the screens, for every runner alike. Without a screen, Docker's own default is enough. */
export const shmSizeOf = (config: Resolved, options: BuildOptions): string | undefined => {
    if (options.docker?.shmSize) return options.docker.shmSize
    if (!hasScreen(config)) return undefined
    const {maxWidth, maxHeight} = config.screen
    // WAYUSE_SCREEN_OUTPUTS may start as many as MAX_OUTPUTS screens.
    const steps = Math.ceil(MAX_OUTPUTS * maxWidth * maxHeight * SHM_BYTES_PER_PIXEL / (SHM_STEP_MIB * 1024 * 1024))
    return `${steps * SHM_STEP_MIB}m`
}

/** The host's name, for a server on the host. */
export const HOST_GATEWAY = "host.docker.internal:host-gateway"

/** The default of docker.ports, for this host alone. */
export const DEFAULT_PORTS = [`127.0.0.1:${PORT}:${PORT}`]

/** The ports to publish, for compose.yml and docker-run.sh alike. */
export const portsOf = (options: BuildOptions): string[] => options.docker?.ports ?? DEFAULT_PORTS

const headerOf = (config: Resolved): string =>
    `# ${generatedBy(config)}`

// Without docker.env, the server of the image takes what it reads from the host. A name it would refuse is left out.
const defaultEnvOf = (config: Resolved) => ({
    ...(config.auth !== false && {WAYUSE_JWT_PUBLIC_KEY: true}),
    ...(hasScreen(config) && {WAYUSE_SCREEN_OUTPUTS: true}),
})

/** The names of docker.env with true, whose values the host gives each container. */
export const passedOf = (config: Resolved, {docker}: BuildOptions): string[] =>
    Object.entries(docker?.env ?? defaultEnvOf(config)).filter(([, value]) => value === true).map(([name]) => name)

const environmentOf = (config: Resolved, options: BuildOptions): string => {
    // Quoted, as YAML reads a name such as TRUE or NULL as its own value.
    const lines = passedOf(config, options).map(name => `      - ${JSON.stringify(name)}`)
    if (!lines.length) return ""
    return ["    environment:", "      # The values come from the shell or from the file of --env-file.", ...lines].join("\n")
}

const shmLineOf = (config: Resolved, options: BuildOptions): string => {
    const size = shmSizeOf(config, options)
    if (!size) return ""
    const line = `    shm_size: "${size}"`
    return hasScreen(config) ? `    # sway keeps the screens in /dev/shm.\n${line}` : line
}

const portLinesOf = (config: Resolved, options: BuildOptions): string => {
    const ports = portsOf(options)
    if (!ports.length) return ""
    const lines = ports.map(port => `      - "${port}"`)
    const page = config.console ? `the console is http://127.0.0.1:${PORT}/console/` : `the server is http://127.0.0.1:${PORT}/`
    // A first port of the configuration's own may publish the server elsewhere.
    if (ports[0] === DEFAULT_PORTS[0]) lines.unshift(`      # From this host alone, ${page}`)
    return ["    ports:", ...lines].join("\n")
}

const hostLineOf = (options: BuildOptions): string => {
    const {hostname, uts} = options.docker ?? {}
    if (hostname) return `    hostname: "${hostname}"`
    if (uts) return `    uts: "${uts}"`
    return ""
}

const bindLinesOf = (options: BuildOptions): string => {
    const rebase = rebaseFrom(options.projectDir ?? "")
    const {volumes = []} = options.docker ?? {}
    const lines = volumes.map(volume => `      - ${JSON.stringify(rebase(volume))}`)
    for (const mount of runMountsOf(options).map(mount => composeMountOf(mount, rebase))) {
        lines.push(`      - type: ${mount.type}`, `        source: ${JSON.stringify(mount.source)}`, `        target: ${JSON.stringify(mount.target)}`)
        if (mount.read_only) lines.push("        read_only: true")
        lines.push("        bind:", `          create_host_path: ${mount.bind.create_host_path}`)
    }
    return lines.join("\n")
}

/**
 * compose.yml
 */
export const composeOf = (config: Resolved, options: BuildOptions = {}): string => `
${headerOf(config)}
# Include it from the project's compose file. Run alone, it takes this directory for the project.

volumes:
  # The home of ${config.user.name} outlives the image, with Chrome's profile in it.
  ${volumeKeyOf(config)}:
    name: "${homeVolumeOf(config, options)}"

services:
  ${SERVICE}:
    build:
      context: "."
${hostLineOf(options) || "↵"}
${shmLineOf(config, options) || "↵"}
    extra_hosts:
      # A server on this host is http://host.docker.internal:<port>/
      - "${HOST_GATEWAY}"
${portLinesOf(config, options) || "↵"}
${environmentOf(config, options) || "↵"}
    volumes:
      - "${volumeKeyOf(config)}:${homeOf(config.user)}"
${bindLinesOf(options) || "↵"}
`.trimStart().replace(/^↵\n/gm, "")
