// devcontainer.json beside the Dockerfile, for an editor to start the image as a dev container.

import type {WayuseClient} from "wayuse"
import type {BuildOptions} from "./build-options.ts"
import {HOST_GATEWAY, homeVolumeOf, passedOf, portsOf, shmSizeOf} from "./compose.ts"
import {type Rebase, rebaseOnto, rebasedMountOf, workspaceMountOf} from "./docker-binds.ts"
import {homeOf} from "./dockerfile-user.ts"
import {generatedBy} from "./generated.ts"

type Resolved = WayuseClient.Config

const headerOf = (config: Resolved): string =>
    `// ${generatedBy(config)}`

// The folder that the editor opens, from which the directory of the configuration is reached.
const rebaseOf = (options: BuildOptions): Rebase => rebaseOnto("${localWorkspaceFolder}", options.workspaceDir)

const runArgsOf = (config: Resolved, options: BuildOptions): string[] => {
    const {hostname, uts, volumes = []} = options.docker ?? {}
    const shmSize = shmSizeOf(config, options)
    const args = [`--add-host=${HOST_GATEWAY}`]
    if (shmSize) args.unshift(`--shm-size=${shmSize}`)
    if (hostname) args.push(`--hostname=${hostname}`)
    if (uts) args.push(`--uts=${uts}`)
    args.push(...volumes.map(volume => `--volume=${rebaseOf(options)(volume)}`))
    // Not containerEnv, whose values show in the arguments of docker.
    args.push(...passedOf(config, options).flatMap(name => ["-e", name]))
    return args
}

const mountsOf = (config: Resolved, options: BuildOptions): string[] => {
    const {mounts = []} = options.docker ?? {}
    return [`source=${homeVolumeOf(config, options)},target=${homeOf(config.user)},type=volume`, ...mounts.map(mount => rebasedMountOf(mount, rebaseOf(options)))]
}

// Without the two, an editor binds the folder under the name it has on the host.
const workspaceOf = (options: BuildOptions): {workspaceMount?: string, workspaceFolder?: string} => {
    const {workspaceFolder} = options.docker ?? {}
    if (workspaceFolder == null) return {}
    return {workspaceMount: rebasedMountOf(workspaceMountOf(workspaceFolder), rebaseOf(options)), workspaceFolder}
}

/**
 * devcontainer.json
 */
export const devcontainerOf = (config: Resolved, options: BuildOptions = {}): string => {
    const ports = portsOf(options)
    const json = {
        build: {dockerfile: "Dockerfile"},
        // The command of the image starts the server. An editor would run one that only waits in its place.
        overrideCommand: false,
        // The image of docker.from may name another user for an editor to enter as.
        remoteUser: config.user.name,
        runArgs: runArgsOf(config, options),
        ...(ports.length > 0 && {appPort: ports}),
        ...workspaceOf(options),
        mounts: mountsOf(config, options),
        ...options.devcontainer,
    }
    const header = headerOf(config)
    const body = JSON.stringify(json, null, 2).replace(/(\n +"-e",)\n +(")/gs, "$1 $2")
    return `${header}\n${body}\n`
}
