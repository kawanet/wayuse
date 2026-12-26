import {type ParseArgsOptionsConfig, parseArgs} from "node:util"
import type {WayuseClient} from "wayuse"
import {STDERR, STDOUT} from "../api/exec-protocol.ts"
import {hasRun} from "../config/features.ts"
import {createOutputFlow} from "../terminal/output-flow.ts"
import {optionsLength} from "../utils/options-length.ts"
import {clientOf} from "./cli-api.ts"
import {type ExecInput, sendInput} from "./cli-exec-input.ts"
import {type ExecTerminal, openTerminal} from "./cli-exec-tty.ts"
import {type CLIIO, type CommandHandler, ENV_FILE_OPTION, EXIT_FAILURE, type Output, UsageError} from "./cli-io.ts"
import {withEnvFiles} from "./cli-profile.ts"

const OPTIONS = {
    ...ENV_FILE_OPTION,
    tty: {type: "boolean", short: "t"},
    workdir: {type: "string", short: "w"},
} as const

type Target =
    | {name: "exec", command: string[], cwd?: string, tty?: boolean}
    | {name: "run", run: string, tty: true}
type ExecExit = WayuseClient.ExecExit
type ExecPause = WayuseClient.ExecPause
type ExecResize = WayuseClient.ExecResize

const disabled = (name: Target["name"]) => `terminal.${name} is not enabled in this image\n`

// The low mark keeps the output busy while the server hears it may go on. The high one bounds the memory. The STDIN waits on the same marks.
const HIGH_WATER = 1024 * 1024
const LOW_WATER = 256 * 1024

// An output closed first, as by `head`, ends exec as SIGPIPE ends a command. It is no failure of wayuse.
const EXIT_SIGPIPE = 141

/**
 * Where the command starts among the arguments after exec. It takes its own options, which wayuse does not read.
 */
export const commandAt = (args: string[], options: ParseArgsOptionsConfig): number => {
    // A -- ends the options of exec, and is no part of the command.
    const at = optionsLength(args, options)
    return args[at] === "--" ? at + 1 : at
}

// The DOM declaration omits the headers supported by Node.js.
const NodeWebSocket = WebSocket as typeof WebSocket & {new(url: string, options: {headers: Record<string, string>}): WebSocket}

// Node.js's WebSocket tells neither the status of a refusal nor closes after it, so the error alone settles it.
const execOf = (url: string, target: Target, io: CLIIO) => new Promise<ExecExit | undefined>(resolve => {
    const {tty = false} = target
    const token = io.env.WAYUSE_JWT
    const ws = new NodeWebSocket(url, {headers: token ? {authorization: `Bearer ${token}`} : {}})
    ws.binaryType = "arraybuffer"
    let opened = false
    let exit: ExecExit | undefined
    let input: ExecInput | undefined
    let terminal: ExecTerminal | undefined

    // The terminal is taken once the command can have its keys. Until then, Ctrl-C ends wayuse.
    ws.addEventListener("open", () => {
        opened = true
        if (tty) terminal = openTerminal(io, size => ws.send(JSON.stringify({tty: size} satisfies ExecResize)))
        const request: WayuseClient.ExecRequest | WayuseClient.RunRequest = target.name === "run"
            ? {run: target.run, tty: terminal!.size}
            : {command: target.command, cwd: target.cwd, tty: terminal?.size}
        ws.send(JSON.stringify(request))
        input = sendInput(ws, io.stdin, {high: HIGH_WATER, low: LOW_WATER, terminal: tty, fail})
    })

    // The server holds the output back while this one cannot write it out as fast as it comes.
    const flow = createOutputFlow({
        high: HIGH_WATER,
        low: LOW_WATER,
        pause: () => ws.send(JSON.stringify({pause: true} satisfies ExecPause)),
        resume: () => ws.send(JSON.stringify({pause: false} satisfies ExecPause)),
    })

    // The command is hung up on as for a client that leaves. A failed output may tell its error again, so the listeners stay.
    let failed = false
    const fail = (error: Error) => {
        failed = true
        terminal?.close()
        ws.close()
        resolve((error as NodeJS.ErrnoException).code === "EPIPE" ? {code: EXIT_SIGPIPE} : {code: EXIT_FAILURE, message: error.message})
    }
    io.stdout.on?.("error", fail)
    io.stderr.on?.("error", fail)

    // It ends once the output is out, so a reader that leaves before then still ends it with 141.
    let writing = 0
    let closed: ExecExit | undefined
    const settle = () => {
        if (failed || !closed || writing) return
        io.stdout.off?.("error", fail)
        io.stderr.off?.("error", fail)
        terminal?.close()
        resolve(closed)
    }

    const write = (output: Output, chunk: Uint8Array) => {
        writing++
        const written = flow(chunk.byteLength)
        output.write(chunk, error => {
            if (error) return fail(error)
            written()
            writing--
            settle()
        })
    }

    // The server asks for a pause of the STDIN, as this one does of the output. Its last message tells how the command ended.
    const control = ({pause, code, ...rest}: Partial<ExecPause & ExecExit>) => {
        if (typeof pause === "boolean") input?.hold(pause)
        if (typeof code === "number") exit = {code, ...rest}
    }

    ws.addEventListener("message", ({data}) => {
        if (typeof data === "string") return control({...JSON.parse(data)})
        const bytes = new Uint8Array(data as ArrayBuffer)
        if (bytes[0] === STDOUT) write(io.stdout, bytes.subarray(1))
        if (bytes[0] === STDERR) write(io.stderr, bytes.subarray(1))
    })

    ws.addEventListener("error", () => {
        if (!opened) resolve(undefined)
    })

    // Closed before the command ended, the WebSocket says why in the place of the command.
    ws.addEventListener("close", ({code, reason}) => {
        input?.stop()
        closed = exit ?? {code: EXIT_FAILURE, message: `${url} closed: ${code} ${reason}`.trimEnd()}
        settle()
    })
})

const runExec = async (target: Target, io: CLIIO): Promise<number> => {
    // The terminal in the container takes its keys from one here. The message is that of docker exec -it.
    if (target.tty && !io.stdin?.isTTY) {
        io.stderr.write("the input device is not a TTY\n")
        return EXIT_FAILURE
    }

    const client = clientOf(io)
    const url = client.wsUrlOf(target.name)
    const exit = await execOf(url, target, io)
    if (exit) {
        if (exit.message) io.stderr.write(`${exit.message}\n`)
        return exit.code
    }

    // A refusal says nothing of itself. The likeliest one is told from the configuration.
    const {terminal} = await client.getConfig()
    io.stderr.write(terminal?.[target.name] ? `${url} refused the WebSocket\n` : disabled(target.name))
    return EXIT_FAILURE
}

/** Parses exec options before the container command starts and runs it in the container. */
export const execCommand: CommandHandler = async (args, io) => {
    const end = commandAt(args, OPTIONS)
    const {values} = parseArgs({args: args.slice(0, end), allowPositionals: true, options: OPTIONS})
    if (end === args.length) throw new UsageError("exec takes a command")
    return await runExec({name: "exec", command: args.slice(end), tty: values.tty, cwd: values.workdir}, withEnvFiles(io, values["env-file"]))
}

/** Without a name, listing the choices needs no terminal. */
export const runNamedCommand: CommandHandler = async (args, io) => {
    const {values, positionals} = parseArgs({args, allowPositionals: true, options: ENV_FILE_OPTION})
    if (positionals.length > 1) throw new UsageError("run takes at most one name")
    io = withEnvFiles(io, values["env-file"])
    const [name] = positionals
    if (name != null) return await runExec({name: "run", run: name, tty: true}, io)

    const config = await clientOf(io).getConfig()
    if (!hasRun(config)) {
        io.stderr.write(disabled("run"))
        return EXIT_FAILURE
    }
    for (const [key, {description}] of Object.entries(config.terminal.run)) {
        io.stdout.write(description ? `${key}  ${description}\n` : `${key}\n`)
    }
    return 0
}
