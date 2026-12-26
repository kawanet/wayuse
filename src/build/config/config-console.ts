// console of the configuration, which says how the pages of the console are written.

import type {WayuseBuild} from "@wayuse/build"
import type {WayuseClient} from "wayuse"
import {VERSION} from "../version.ts"
import {ConfigError, isRecord, recordOf, stringOf} from "./config-check.ts"

type Input = WayuseBuild.Config

// Defaults for HTML placeholders that the image does not override.
export const DEFAULT_VARS: Record<string, string> = {title: "wayuse", version: VERSION}

// The entry comes back from there by a path alone, so the address has no scheme and no host of its own.
const SIGN_IN = /^(?![A-Za-z][A-Za-z0-9+.-]*:|[\/\\]{2})\S+$/

/**
 * The console of the resolved configuration. false alone leaves the console out. Its other items take an object.
 */
export const consoleOf = (value: unknown): WayuseClient.ConsoleConfig | undefined => {
    if (value === false) return undefined
    const pages = recordOf<WayuseBuild.ConsoleConfig>(value, "config.console", ["apiTools", "signIn", "vars", "terser"])
    const {apiTools} = pages
    if (apiTools != null && typeof apiTools !== "boolean") throw new ConfigError("config.console.apiTools must be true or false")
    const signIn = stringOf(pages.signIn, "config.console.signIn", SIGN_IN, "")
    return {...(apiTools != null && {apiTools}), ...(signIn && {signIn})}
}

/**
 * The values the pages are written with. They go into the HTML alone, and the resolved configuration does not have them.
 */
export const consoleVarsOf = (input: Input): Record<string, string> => {
    const given = isRecord(input) && isRecord(input.console) ? input.console.vars : undefined
    if (given != null && !isRecord(given)) throw new ConfigError("config.console.vars must be an object")

    const vars = {...DEFAULT_VARS}
    for (const [name, value] of Object.entries(given ?? {})) {
        // An empty string is a value. Only no value at all leaves the default.
        if (value == null) continue
        if (typeof value !== "string") throw new ConfigError(`config.console.vars.${name} must be a string`)
        vars[name] = value
    }
    return vars
}

/**
 * Whether the console's scripts are made small. It decides how the files are written, and the resolved configuration does not have it.
 */
export const consoleTerserOf = (input: Input): boolean => {
    const given = isRecord(input) && isRecord(input.console) ? input.console.terser : undefined
    if (given != null && typeof given !== "boolean") throw new ConfigError("config.console.terser must be true or false")
    return given ?? true
}
