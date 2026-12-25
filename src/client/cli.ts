import {inspect, parseArgs} from "node:util"
import type * as declared from "wayuse"
import {ApiError} from "../api/api-client.ts"
import {EnvFileError} from "../utils/env-file.ts"
import {optionsLength} from "../utils/options-length.ts"
import {authCommand, configCommand, statusCommand} from "./cli-api.ts"
import {chromeCommand} from "./cli-chrome.ts"
import {clipboardCommand} from "./cli-clipboard.ts"
import {execCommand, runNamedCommand} from "./cli-exec.ts"
import {type CLIIO, type CommandHandler, ENV_FILE_OPTION, EXIT_FAILURE, UsageError} from "./cli-io.ts"
import {jwtCommand} from "./cli-jwt.ts"
import {packageOf, runPackage} from "./cli-package.ts"
import {profileFileOf} from "./cli-profile.ts"
import {slotCommand} from "./cli-slot.ts"
import {sshKeyCommand} from "./cli-ssh-key.ts"
import {sshProxyCommand} from "./cli-ssh-proxy.ts"
import {CLIENT_USAGE} from "./usage.ts"
import {VERSION} from "./version.ts"

// help X runs X --help, which X answers if it has its own.
const runHelp: CommandHandler = async (args, io) => {
    const {positionals} = parseArgs({args, allowPositionals: true, options: ENV_FILE_OPTION})
    if (positionals.length > 1) throw new UsageError("help takes one command at most")
    if (positionals[0] != null) return await dispatch(positionals[0], ["--help"], io)
    return await runCommand(["--help"], io)
}

// The commands this package has. Any other belongs to a package of its own, which a project installs by itself.
const COMMANDS: Record<string, CommandHandler> = {
    auth: authCommand,
    config: configCommand,
    status: statusCommand,
    slot: slotCommand,
    clipboard: clipboardCommand,
    chrome: chromeCommand,
    jwt: jwtCommand,
    exec: execCommand,
    run: runNamedCommand,
    "ssh-key": sshKeyCommand,
    "ssh-proxy": sshProxyCommand,
    help: runHelp,
}

// The options before the command, which are those of wayuse itself. -h and -v take no command.
const GLOBAL = {
    profile: {type: "string", multiple: true},
    version: {type: "boolean", short: "v"},
    help: {type: "boolean", short: "h"},
} as const

const dispatch = async (command: string, args: string[], io: CLIIO): Promise<number> => {
    if (Object.hasOwn(COMMANDS, command)) return await COMMANDS[command]!(args, io)

    const other = packageOf(command)
    if (!other) throw new UsageError(`unknown command: ${command}`)
    return await runPackage(other, args, io)
}

// The command line apart from its errors, which runCLI() reports.
const runCommand = async (args: string[], io: CLIIO): Promise<number> => {
    // Read ahead of a package, which is given only what follows its command.
    const at = optionsLength(args, GLOBAL)
    const global = parseArgs({args: args.slice(0, at), options: GLOBAL}).values
    const [command, ...rest] = args.slice(at)

    // A command that has its own -h or -v takes it after itself.
    if (global.help) {
        if (command != null) throw new UsageError("--help takes no command")
        io.stdout.write(CLIENT_USAGE)
        return 0
    }

    if (global.version) {
        if (command != null) throw new UsageError("--version takes no command")
        io.stdout.write(`wayuse ${VERSION}\n`)
        return 0
    }

    if (command == null) throw new UsageError("")

    // A profile reaches the command as one more --env-file, ahead of its own. So a file named by --env-file wins over it.
    const profiles = (global.profile ?? []).map(name => `--env-file=${profileFileOf(name, io.env)}`)
    return await dispatch(command, [...profiles, ...rest], io)
}

/**
 * The command line with everything it touches passed in. CLI() below fills in the process's own.
 */
export const runCLI = async (args: string[], io: CLIIO): Promise<number> => {
    try {
        return await runCommand(args, io)
    } catch (error) {
        // The file is named on the command line, so its own message is the whole story.
        if (error instanceof EnvFileError) {
            io.stderr.write(`${error.message}\n`)
            return EXIT_FAILURE
        }

        // The server's refusal is the whole story: a stack trace would bury it.
        if (error instanceof ApiError) {
            io.stderr.write(`${error.status} ${error.message}\n`)
            return EXIT_FAILURE
        }

        // fetch() hides why it could not connect in the cause, which is the line worth showing.
        if (error instanceof TypeError && error.cause instanceof Error) {
            io.stderr.write(`${error.cause.message}\n`)
            return EXIT_FAILURE
        }

        // parseArgs reports an unknown option as a TypeError with a code of its own.
        if (error instanceof UsageError || (error instanceof TypeError && "code" in error)) {
            if (error.message) io.stderr.write(`${error.message}\n`)
            io.stderr.write(CLIENT_USAGE)
            return EXIT_FAILURE
        }

        // Anything else is unforeseen, and is shown whole. Thrown on, it would end Node.js in 1, as a command run by exec may.
        io.stderr.write(`${inspect(error)}\n`)
        return EXIT_FAILURE
    }
}

export const CLI: typeof declared.CLI = ({args, env = process.env}) =>
    runCLI(args, {env, stdin: process.stdin, stdout: process.stdout, stderr: process.stderr})
