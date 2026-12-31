// The variables of the configuration, for the container or for Chrome alone.

import {RUNTIME_ENV, SCREEN_ENV} from "../dockerfile.ts"
import {ConfigError, recordOf} from "./config-check.ts"

// Each name ends up in a file the build generates, so it takes only what the shell allows.
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/

// The image, Docker and bash set these. The container needs the values they give.
export const CONTAINER_ENV = [...[...RUNTIME_ENV, ...SCREEN_ENV].map(line => line.split("=")[0]!), "PATH", "HOME", "HOSTNAME", "PWD", "SHLVL", "_"]

/** The variables with names that the container may take. Their values are the caller's to check. */
export const envEntriesOf = (input: unknown, path: string, taken: readonly string[]): [string, unknown][] =>
    Object.entries(recordOf<Record<string, unknown>>(input, path, Object.keys(input ?? {}))).map(entry => {
        const [name] = entry
        if (!ENV_NAME.test(name)) throw new ConfigError(`${path} has an invalid name: ${JSON.stringify(name)}`)
        if (taken.includes(name)) throw new ConfigError(`${path} cannot set ${name}, which the container sets itself`)
        return entry
    })

export const envOf = (input: unknown, path: string, taken: readonly string[]): Record<string, string> =>
    Object.fromEntries(envEntriesOf(input, path, taken).map(([name, value]) => {
        if (typeof value !== "string") throw new ConfigError(`${path}.${name} must be a string`)
        return [name, value]
    }))
