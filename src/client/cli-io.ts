import {writeFile} from "node:fs/promises"
import type {Readable} from "node:stream"
import type {WayuseClient} from "wayuse"
import {pathFrom} from "../utils/path-from.ts"

export type Env = Record<string, string | undefined>

// Any failure of wayuse itself. Commands, shells and docker seldom use 95, so it stands apart from a code that exec passes on.
export const EXIT_FAILURE = 95

// An output closed first, as by `head`, ends a command as SIGPIPE does. It is no failure of wayuse.
export const EXIT_SIGPIPE = 141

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
    readonly env: Env
    /** The directory a relative path is read from and written to. Default: the current directory of the process. */
    readonly cwd?: string
    /** Default: none, as for a terminal. */
    readonly stdin?: Input
    readonly stdout: Output
    readonly stderr: Output
    readonly fetch?: WayuseClient.ClientOptions["fetch"]
    /** The files of --profile, then those of --env-file. Of them a later one wins. */
    readonly envFiles?: string[]
    /** The environment that a package and its configuration read. Default: process.env. */
    readonly processEnv?: Record<string, string | undefined>
    /** Loads the package of a subcommand. Default: as Node.js finds it from this package. */
    readonly load?: (name: string) => Promise<CommandPackage>
}

/**
 * A package that holds a subcommand. Its CLI() takes the arguments after the subcommand, and resolves to the exit code.
 *
 * - `--help`, `-h`: alone, prints its help on STDOUT.
 * - `--version`, `-v`: alone, prints its version on STDOUT.
 */
export interface CommandPackage {
    CLI(options: {args: string[]}): Promise<number>
}

/** The same io with some of it replaced. A copy would read process.stdin and the like ahead of their use. */
export const extendIO = (io: CLIIO, fields: Partial<CLIIO>): CLIIO => Object.create(io, Object.getOwnPropertyDescriptors(fields))

export type CommandHandler = (args: string[], io: CLIIO) => Promise<number> | number

/** Wrong arguments: they end in the reason, where the help is, and EXIT_FAILURE. */
export class UsageError extends Error {
}

/** A command without its subcommand. It ends in the help of the command, which lists them. */
export class NoSubcommandError extends Error {
}

/** The error for a word that the command does not have, or for none. */
export const unknownCommand = (command: string, word: string | undefined): Error =>
    (word == null ? new NoSubcommandError(`${command} takes a command`) : new UsageError(`unknown command: ${command} ${word}`))

// The only item of a list. Otherwise the command fails and shows the items to choose from.
export const soleOf = <T>(items: T[], heading: string, lineOf: (item: T) => string): T => {
    if (items.length !== 1) throw new UsageError(`${heading}:${items.map(item => `\n  ${lineOf(item)}`).join("")}`)
    return items[0]!
}

export const jsonOf = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`

export const printJson = (io: CLIIO, value: unknown): void => {
    io.stdout.write(jsonOf(value))
}

// JWT output creates a new file. Captures may replace an earlier one.
export const writeOutput = async (io: CLIIO, file: string | undefined, data: string | Uint8Array, createMode?: number): Promise<void> => {
    if (!file || file === "-") {
        io.stdout.write(data)
        return
    }
    if (createMode == null) return writeFile(pathFrom(io.cwd, file), data)

    await writeFile(pathFrom(io.cwd, file), data, {flag: "wx", mode: createMode})
}

// <width>x<height>, as a size is written on a command line.
export const sizeOf = (size: string, usage: string): {width: number, height: number} => {
    const [, width, height] = /^(\d+)x(\d+)$/.exec(size) ?? []
    if (!width || !height) throw new UsageError(usage)
    return {width: Number(width), height: Number(height)}
}

// Two numbers, as both click commands take a point.
export const pointOf = (args: string[], usage: string): {x: number, y: number} => {
    const [x, y] = args.map(Number)
    if (args.length !== 2 || !Number.isFinite(x) || !Number.isFinite(y)) throw new UsageError(usage)
    return {x: x!, y: y!}
}
