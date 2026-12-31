import {existsSync} from "node:fs"
import {homedir} from "node:os"
import {isAbsolute, join} from "node:path"
import {loadEnvFiles} from "../utils/env-file.ts"
import {type CLIIO, type Env, UsageError, extendIO} from "./cli-io.ts"

// The configuration directory of the user, when the environment tells it. The XDG Base Directory Specification has a relative XDG_CONFIG_HOME ignored.
const configOf = ({XDG_CONFIG_HOME, HOME}: Env): string | undefined => {
    if (XDG_CONFIG_HOME && isAbsolute(XDG_CONFIG_HOME)) return XDG_CONFIG_HOME
    if (HOME) return join(HOME, ".config")
}

/**
 * The file of a profile, which is <name>.env under wayuse in the configuration directory of the user. A / in the name makes a directory there.
 */
export const profileFileOf = (name: string, env: Env): string => {
    // --env-file takes a file anywhere, so a profile has no need of a path.
    if (!name || isAbsolute(name)) throw new UsageError(`--profile takes a name: ${name}`)

    return join(configOf(env) ?? join(homedir(), ".config"), "wayuse", `${name}.env`)
}

// Only the environment handed in tells where it is. So whoever calls CLI() with an environment of their own reads no file of the user by chance.
const defaultFileOf = (env: Env): string | undefined => {
    const config = configOf(env)
    const file = config && join(config, "wayuse", "default.env")
    if (file && existsSync(file)) return file
}

/**
 * The environment with the variables of the files filled in. Without a file named, the default profile stands in, if the user has one.
 */
export const withEnvFiles = (io: CLIIO): CLIIO => {
    // A copy of it: whoever calls CLI() with an environment of their own is given no secret back in it.
    const env = {...io.env}
    const named = io.envFiles ?? []
    const file = named.length ? undefined : defaultFileOf(io.env)
    loadEnvFiles(file ? [file] : named, env, io.cwd)
    return extendIO(io, {env})
}
