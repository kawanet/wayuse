// output of the configuration, which says where a build writes and for which runner. It is the host's, and the image has none of it.

import type {WayuseBuild} from "@wayuse/build"
import type {Runner} from "../build-options.ts"
import {ConfigError, isRecord, recordOf} from "./config-check.ts"

type Input = WayuseBuild.Config

// A path of the host that builds. It reaches no Dockerfile and no script, so any that is not empty will do.
const OUTPUT_DIR = /^[^\0]+$/

const OUTPUT_KEYS: (keyof WayuseBuild.OutputConfig)[] = ["dir", "runner"]
const RUNNERS: readonly Runner[] = ["compose", "sh", "devcontainer"]

const optionalDir = (value: unknown, name: string): string | undefined => {
    if (value == null) return undefined
    if (value === "") throw new ConfigError(`${name} must not be empty`)
    if (typeof value !== "string" || !OUTPUT_DIR.test(value)) throw new ConfigError(`${name} is not valid: ${JSON.stringify(value)}`)
    return value
}

/**
 * Where the build directory is written: the one the command line gives, or else config.output.dir.
 * It is a path of the host that builds, and the resolved configuration does not have it.
 */
export const outputDirOf = (input: Input, given?: string): string => {
    const output = recordOf<WayuseBuild.OutputConfig>(isRecord(input) ? input.output : undefined, "config.output", OUTPUT_KEYS)
    // Checked even where the command line gives the directory, so a mistake does not wait for the day it is used.
    const set = optionalDir(output.dir, "config.output.dir")
    const dir = optionalDir(given, "--dir") ?? set
    if (!dir) throw new ConfigError("config.output.dir is not set, and --dir is not given")
    return dir
}

const optionalRunner = (value: unknown, name: string): Runner | undefined => {
    if (value == null) return undefined
    if (!RUNNERS.includes(value as Runner)) throw new ConfigError(`${name} takes "compose", "sh" or "devcontainer": ${JSON.stringify(value)}`)
    return value as Runner
}

/**
 * What runs the image: the one the command line gives, or else config.output.runner. It is the host's, and the resolved configuration does not have it.
 */
export const runnerOf = (input: Input, given?: string): Runner => {
    const output = recordOf<WayuseBuild.OutputConfig>(isRecord(input) ? input.output : undefined, "config.output", OUTPUT_KEYS)
    // Checked even where the command line gives the runner, as the directory is.
    const set = optionalRunner(output.runner, "config.output.runner")
    return optionalRunner(given, "--runner") ?? set ?? "compose"
}
