// The scripts beside the Dockerfile that build and run the image without Docker Compose, such as from a systemd unit.

import type {WayuseClient} from "wayuse"
import type {BuildOptions} from "./build-options.ts"
import {HOST_GATEWAY, SERVICE, homeVolumeOf, passedOf, portsOf, projectOf, shmSizeOf} from "./compose.ts"
import {rebaseOnto, rebasedMountOf, runMountsOf, shellDirOf} from "./docker-binds.ts"
import {homeOf} from "./dockerfile-user.ts"
import {generatedBy} from "./generated.ts"
import {escapeInQuotes, shellDefaultsOf} from "./shell-env.ts"

type Resolved = WayuseClient.Config

const headerOf = (config: Resolved): string =>
    `# ${generatedBy(config)}`

const imageOf = (options: BuildOptions): string => `${projectOf(options.project ?? SERVICE)}-${SERVICE}`
const containerOf = (options: BuildOptions): string => `${projectOf(options.project ?? SERVICE)}-${SERVICE}-1`

/**
 * docker-build.sh
 */
export const dockerBuildOf = (config: Resolved, options: BuildOptions = {}): string => `
#!/bin/bash
${headerOf(config)}
# Builds the image of this directory, under the name docker-run.sh starts. The arguments go to docker build as its options.
set -eu

${shellDefaultsOf({WAYUSE_IMAGE: imageOf(options)})}
exec docker build -t "$WAYUSE_IMAGE" "$@" "$(dirname "$0")"
`.trimStart()

// The directory of the configuration, where a path of the binds that starts with ./ or ../ begins.
const PROJECT_DIR = "$PROJECT_DIR"

const bindArgsOf = (options: BuildOptions): string => {
    const rebase = rebaseOnto(PROJECT_DIR)
    const {volumes = []} = options.docker ?? {}
    const lines = [
        ...volumes.map(volume => `    -v "${rebase(escapeInQuotes(volume))}" \\`),
        ...runMountsOf(options).map(mount => `    --mount "${rebasedMountOf(escapeInQuotes(mount), rebase)}" \\`),
    ]
    return lines.map(line => `${line}\n`).join("")
}

const projectDirOf = (options: BuildOptions): string => {
    if (!bindArgsOf(options).includes(PROJECT_DIR)) return ""
    return `PROJECT_DIR=$(cd "$(dirname "$0")${escapeInQuotes(shellDirOf(options.projectDir ?? ""))}" && pwd)\n`
}

const runOptionsOf = (config: Resolved, options: BuildOptions): string => {
    const {hostname, uts} = options.docker ?? {}
    const lines = passedOf(config, options).map(name => `    -e ${name} \\`)
    if (uts) lines.unshift(`    --uts ${uts} \\`)
    if (hostname) lines.unshift(`    --hostname "${hostname}" \\`)
    lines.unshift(...portsOf(options).map(port => `    -p "${port}" \\`))
    lines.unshift(`    --add-host ${HOST_GATEWAY} \\`)
    const shmSize = shmSizeOf(config, options)
    if (shmSize) lines.unshift(`    --shm-size ${shmSize} \\`)
    return lines.join("\n")
}

/**
 * docker-run.sh
 */
export const dockerRunOf = (config: Resolved, options: BuildOptions = {}): string => `
#!/bin/bash
${headerOf(config)}
# Runs the image in the foreground, for systemd to watch. The arguments go to docker run as its options.
set -eu

# A value in the environment wins, such as one that EnvironmentFile= of a systemd unit gives.
${shellDefaultsOf({WAYUSE_IMAGE: imageOf(options)})}${projectDirOf(options)}
# The container gets the variables named here alone, so a private key in the environment stays out.
exec docker run --rm --name ${containerOf(options)} \\
${runOptionsOf(config, options)}
    -v ${homeVolumeOf(config, options)}:${homeOf(config.user)} \\
${bindArgsOf(options)}    "$@" \\
    "$WAYUSE_IMAGE"
`.trimStart()
