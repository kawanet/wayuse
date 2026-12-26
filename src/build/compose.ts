// The compose file beside the Dockerfile, for the compose file of a project to include.

import type {WayuseClient} from "wayuse"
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

/** The size of /dev/shm, where sway keeps the screens, for compose.yml and docker-run.sh alike. */
export const shmSizeOf = (config: Resolved, options: BuildOptions): string => {
    if (options.docker?.shmSize) return options.docker.shmSize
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

/**
 * The variables the container reads, each with the value the image has.
 */
export const passedOf = (config: Resolved): Record<string, string> => ({
    WAYUSE_SCREEN_OUTPUTS: String(config.screen.outputs),
    // The key is given to each container. One that checks no token refuses a key.
    ...(config.auth !== false && {WAYUSE_JWT_PUBLIC_KEY: ""}),
})

const environmentOf = (config: Resolved): string => {
    const lines = Object.entries(passedOf(config)).map(([name, value]) => {
        const interpolated = `\${${name}:-${value}}`
        return `      ${name}: ${JSON.stringify(interpolated)}`
    })
    return lines.join("\n")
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
    # sway keeps the screens in /dev/shm.
    shm_size: "${shmSizeOf(config, options)}"
    extra_hosts:
      # A server on this host is http://host.docker.internal:<port>/
      - "${HOST_GATEWAY}"
${portLinesOf(config, options) || "↵"}
    environment:
      # A value from the shell or from the file of --env-file wins.
${environmentOf(config)}
    volumes:
      - "${volumeKeyOf(config)}:${homeOf(config.user)}"
${bindLinesOf(options) || "↵"}
`.trimStart().replace(/^↵\n/gm, "")
