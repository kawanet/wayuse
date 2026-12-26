// What a command run for /exec or /run does alike, with pipes or in a terminal.

import {statSync} from "node:fs"
import type {WayuseClient} from "wayuse"

type ExecExit = WayuseClient.ExecExit

export interface ExecRunOptions {
    log(message: string): void
    /** The environment the commands inherit. Default: the one of this server. */
    env?: NodeJS.ProcessEnv
}

// A later message may ask for a pause or for its end, end the STDIN, or give the size of the terminal. Any other is left for a later version.
export const controlOf = (text: string): {pause?: unknown, eof?: unknown, tty?: unknown} => {
    try {
        return {...JSON.parse(text)}
    } catch {
        return {}
    }
}

const isDirectory = (path: string): boolean => {
    try {
        return statSync(path).isDirectory()
    } catch {
        return false
    }
}

// As a shell says it: 127 for a command it cannot find, and 126 for one it finds and cannot run.
// spawn() fails alike for a cwd it cannot enter, so the cwd is looked at once the command has failed.
export const failureOf = (file: string, error: NodeJS.ErrnoException, cwd?: string): ExecExit => {
    if (cwd != null && !isDirectory(cwd)) return {code: 126, message: `${cwd}: no such directory`}
    return error.code === "ENOENT" ? {code: 127, message: `${file}: command not found`} : {code: 126, message: `${file}: ${error.message}`}
}
