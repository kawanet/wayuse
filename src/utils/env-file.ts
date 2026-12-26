import {readFileSync} from "node:fs"
import {parseEnv} from "node:util"
import {pathFrom} from "./path-from.ts"

/** What a command line reads the environment through, so a test stands in for the process's own. */
export type MutableEnv = Record<string, string | undefined>

/** A file named by --env-file that could not be read. The command line ends in its message alone. */
export class EnvFileError extends Error {
}

const readEnvFile = (file: string, cwd?: string): MutableEnv => {
    try {
        return parseEnv(readFileSync(pathFrom(cwd, file), "utf8"))
    } catch (error) {
        // `node --env-file` says "not found" for the one that is missing, and its own message adds nothing.
        const {code} = error as {code?: string}
        throw new EnvFileError(`${file}: ${code === "ENOENT" ? "not found" : code ?? (error as Error).message}`)
    }
}

/**
 * Fills in from the files what the environment does not carry, as the --env-file of Node.js does:
 * whoever exported a variable means it, so the environment wins, and of the files the last one named wins.
 * A relative path is read from cwd. Default: the current directory of the process.
 */
export const loadEnvFiles = (files: string[] | undefined, env: MutableEnv, cwd?: string): void => {
    if (files == null || !files.length) return

    const values: MutableEnv = {}
    for (const file of files) Object.assign(values, readEnvFile(file, cwd))

    for (const [name, value] of Object.entries(values)) {
        // parseEnv() types a value as it does process.env, where one may be missing.
        if (value != null && env[name] == null) env[name] = value
    }
}
