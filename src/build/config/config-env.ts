// The variables of the configuration, for the container or for Chrome alone.

import {RUNTIME_ENV} from "../dockerfile.ts"
import {ConfigError, recordOf} from "./config-check.ts"

// Each name ends up in a file the build generates, so it takes only what the shell allows.
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/

// The image, Docker and bash set these. The container needs the values they give.
export const CONTAINER_ENV = [...RUNTIME_ENV.map(line => line.split("=")[0]!), "PATH", "HOME", "HOSTNAME", "PWD", "SHLVL", "_"]

export const envOf = (input: unknown, path: string, taken: readonly string[]): Record<string, string> => {
    const env: Record<string, string> = {}
    for (const [name, value] of Object.entries(recordOf<Record<string, unknown>>(input, path, Object.keys(input ?? {})))) {
        if (!ENV_NAME.test(name)) throw new ConfigError(`${path} has an invalid name: ${JSON.stringify(name)}`)
        if (taken.includes(name)) throw new ConfigError(`${path} cannot set ${name}, which the container sets itself`)
        if (typeof value !== "string") throw new ConfigError(`${path}.${name} must be a string`)
        env[name] = value
    }
    return env
}
