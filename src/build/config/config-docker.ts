// docker of the configuration, which says what the image is built on and how the host runs it.

import type {WayuseBuild} from "@wayuse/build"
import type {DockerOptions} from "../build-options.ts"
import {DEFAULT_PORTS} from "../compose.ts"
import {DEFAULT_FROM} from "../dockerfile.ts"
import {ConfigError, isRecord, recordOf} from "./config-check.ts"
import {CONTAINER_ENV, envEntriesOf} from "./config-env.ts"
import {mountsOf, volumesOf} from "./config-mounts.ts"

// A reference to an image is one word of a Dockerfile. Docker checks the rest of its syntax itself.
const FROM = /^\S+$/

// The characters of Docker's syntax for a port, which the generated files quote as they are. Docker checks the syntax itself.
const PORT_CHARS = /^[0-9A-Za-z.:\[\]\/-]+$/

// A unit is required, as a number alone would be bytes.
const SIZE = /^[1-9]\d*[kmg]$/

// Docker itself checks the length alone.
const HOSTNAME = /^(?=.{1,64}$)[A-Za-z0-9_](?:[A-Za-z0-9_-]*[A-Za-z0-9_])?(?:\.[A-Za-z0-9_](?:[A-Za-z0-9_-]*[A-Za-z0-9_])?)*$/

// The generated files say the path as it is, so it has none of what Docker, the shell or a Dockerfile would read.
const FOLDER = /^\/[^\x00-\x20\x7f"'$`\\,:]+$/

/**
 * How Docker builds the image and runs it. The resolved configuration does not have it.
 */
export const dockerOf = (input: WayuseBuild.Config): DockerOptions => {
    const docker = recordOf<WayuseBuild.DockerConfig>(isRecord(input) ? input.docker : undefined, "config.docker", ["from", "env", "ports", "hostname", "uts", "shmSize", "homeVolume", "workspaceFolder", "volumes", "mounts"])
    // Docker refuses the two together.
    if (docker.hostname != null && docker.uts != null) throw new ConfigError("config.docker.hostname and config.docker.uts do not go together")
    return {
        ...(docker.from != null && {from: fromOf(docker.from)}),
        ...(docker.env != null && {env: dockerEnvOf(docker.env)}),
        ports: portsOf(docker.ports),
        ...(docker.hostname != null && {hostname: hostnameOf(docker.hostname)}),
        ...(docker.uts != null && {uts: utsOf(docker.uts)}),
        ...(docker.shmSize != null && {shmSize: shmSizeOf(docker.shmSize)}),
        ...(docker.homeVolume != null && {homeVolume: homeVolumeOf(docker.homeVolume)}),
        ...(docker.workspaceFolder != null && {workspaceFolder: workspaceFolderOf(docker.workspaceFolder)}),
        ...(docker.volumes != null && {volumes: volumesOf(docker.volumes)}),
        ...(docker.mounts != null && {mounts: mountsOf(docker.mounts)}),
    }
}

const fromOf = (input: unknown): string => {
    if (typeof input === "string" && FROM.test(input)) return input
    throw new ConfigError(`config.docker.from takes an image as FROM of a Dockerfile takes it, such as ${JSON.stringify(DEFAULT_FROM)}: ${JSON.stringify(input)}`)
}

const dockerEnvOf = (input: unknown): Record<string, string | true> =>
    Object.fromEntries(envEntriesOf(input, "config.docker.env", CONTAINER_ENV).map(([name, value]) => {
        if (value === true) return [name, value]
        if (typeof value !== "string") throw new ConfigError(`config.docker.env.${name} must be a string, or true`)
        // An instruction of a Dockerfile ends with its line.
        if (/[\0\r\n]/.test(value)) throw new ConfigError(`config.docker.env.${name} must be on one line`)
        return [name, value]
    }))

const portsOf = (input: unknown): string[] => {
    const ports = input ?? DEFAULT_PORTS
    if (Array.isArray(ports) && ports.every(port => typeof port === "string" && PORT_CHARS.test(port))) return ports
    throw new ConfigError(`config.docker.ports takes a list of ports as docker run -p takes them, such as ${JSON.stringify(DEFAULT_PORTS)}: ${JSON.stringify(ports)}`)
}

const hostnameOf = (input: unknown): string => {
    if (typeof input === "string" && HOSTNAME.test(input)) return input
    throw new ConfigError(`config.docker.hostname takes letters, digits, underscores and hyphens, joined by dots, up to 64 of them: ${JSON.stringify(input)}`)
}

const utsOf = (input: unknown): "host" => {
    if (input === "host") return input
    throw new ConfigError(`config.docker.uts takes "host" alone: ${JSON.stringify(input)}`)
}

const shmSizeOf = (input: unknown): string => {
    if (typeof input === "string" && SIZE.test(input)) return input
    throw new ConfigError(`config.docker.shmSize takes a size such as "512m" or "1g": ${JSON.stringify(input)}`)
}

const homeVolumeOf = (input: unknown): string => {
    if (typeof input === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_.-]+$/.test(input)) return input
    throw new ConfigError(`config.docker.homeVolume takes a Docker volume name, such as "shared_home": ${JSON.stringify(input)}`)
}

const workspaceFolderOf = (input: unknown): string => {
    if (typeof input === "string" && FOLDER.test(input)) return input
    throw new ConfigError(`config.docker.workspaceFolder takes an absolute path in the container, such as "/workspaces/myproject": ${JSON.stringify(input)}`)
}
