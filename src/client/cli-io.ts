import {writeFile} from "node:fs/promises"
import {resolve} from "node:path"
import type {Readable} from "node:stream"
import type {WayuseClient} from "wayuse"

export type Env = Record<string, string | undefined>

// Any failure of wayuse itself. Commands, shells and docker seldom use 95, so it stands apart from a code that exec passes on.
export const EXIT_FAILURE = 95

/** Where a command line writes, such as process.stdout. The callback of a write tells when its bytes are out. */
export interface Output {
    write(data: string | Uint8Array, callback?: (error?: Error | null) => void): unknown
    /** An output that fails, such as a pipe that its reader closed first, tells it here. Without a listener, Node.js throws it. */
    on?(event: "error", listener: (error: Error) => void): unknown
    off?(event: "error", listener: (error: Error) => void): unknown
    /** A terminal tells its size, and a "resize" when it changes. */
    on?(event: "resize", listener: () => void): unknown
    off?(event: "resize", listener: () => void): unknown
    columns?: number
    rows?: number
}

/** Where a command line reads, such as process.stdin. */
export type Input = Readable & {isTTY?: boolean, fd?: number, setRawMode?(mode: boolean): unknown}

/** What a command line touches besides its arguments, so a test stands in for each. */
export interface CLIIO {
    env: Env
    /** The directory a relative path is read from and written to. Default: the current directory of the process. */
    cwd?: string
    /** Default: none, as for a terminal. */
    stdin?: Input
    stdout: Output
    stderr: Output
    fetch?: WayuseClient.ClientOptions["fetch"]
    /** Loads the package of a subcommand. Default: as Node.js finds it from this package. */
    load?: (name: string) => Promise<CommandPackage>
}

/** A package that holds a subcommand. Its CLI() takes the arguments after the subcommand, and resolves to the exit code. */
export interface CommandPackage {
    CLI(options: {args: string[]}): Promise<number>
}

export type CommandHandler = (args: string[], io: CLIIO) => Promise<number> | number

export const ENV_FILE_OPTION = {
    "env-file": {type: "string", multiple: true},
} as const

/** Wrong arguments: they end in the reason, the usage and EXIT_FAILURE. */
export class UsageError extends Error {
}

export const jsonOf = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`

export const printJson = (io: CLIIO, value: unknown): void => {
    io.stdout.write(jsonOf(value))
}

/** A file the arguments name, from the cwd of the command line. */
export const pathOf = (io: CLIIO, file: string): string => resolve(io.cwd ?? ".", file)

// JWT output creates a new file. Captures may replace an earlier one.
export const writeOutput = async (io: CLIIO, file: string | undefined, data: string | Uint8Array, createMode?: number): Promise<void> => {
    if (!file || file === "-") {
        io.stdout.write(data)
        return
    }
    if (createMode == null) return writeFile(pathOf(io, file), data)

    await writeFile(pathOf(io, file), data, {flag: "wx", mode: createMode})
}

// Two whole numbers, as both click commands take a pixel.
export const pointOf = (args: string[], usage: string): {x: number, y: number} => {
    const [x, y] = args.map(Number)
    if (args.length !== 2 || !Number.isInteger(x) || !Number.isInteger(y)) throw new UsageError(usage)
    return {x: x!, y: y!}
}
