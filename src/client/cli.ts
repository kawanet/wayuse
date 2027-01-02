import {inspect, parseArgs} from "node:util"
import type * as declared from "wayuse"
import {ApiError} from "../api/api-client.ts"
import {EnvFileError} from "../utils/env-file.ts"
import {optionsLength} from "../utils/options-length.ts"
import {soleOptionOf} from "../utils/sole-option.ts"
import {chromeCommand} from "./chrome/cli-chrome.ts"
import {authCommand, configCommand, statusCommand} from "./cli-api.ts"
import {clipboardCommand} from "./cli-clipboard.ts"
import {type CLIIO, type CommandHandler, EXIT_FAILURE, NoSubcommandError, UsageError, extendIO} from "./cli-io.ts"
import {jwtCommand} from "./cli-jwt.ts"
import {packageOf, runPackage} from "./cli-package.ts"
import {profileFileOf, withEnvFiles} from "./cli-profile.ts"
import {slotCommand} from "./cli-slot.ts"
import {execCommand, runNamedCommand} from "./exec/cli-exec.ts"
import {sshKeyCommand} from "./ssh/cli-ssh-key.ts"
import {sshProxyCommand} from "./ssh/cli-ssh-proxy.ts"
import {sshCommand} from "./ssh/cli-ssh.ts"
import {CLIENT_USAGE, type Command, isCommand, usageOf} from "./usage.ts"
import {VERSION} from "./version.ts"

// help is --help by another name. The help of one command is that command with --help.
const runHelp: CommandHandler = (args, io) => {
    if (args.length && soleOptionOf(args) !== "help") throw new UsageError(`help takes no argument: ${args.join(" ")}`)
    io.stdout.write(CLIENT_USAGE)
    return 0
}

// The commands this package has. Any other belongs to a package of its own, which a project installs by itself.
const COMMANDS: Record<Command, CommandHandler> = {
    auth: authCommand,
    config: configCommand,
    status: statusCommand,
    slot: slotCommand,
    clipboard: clipboardCommand,
    chrome: chromeCommand,
    jwt: jwtCommand,
    exec: execCommand,
    run: runNamedCommand,
    ssh: sshCommand,
    "ssh-key": sshKeyCommand,
    "ssh-proxy": sshProxyCommand,
}

// The options before the command, which are those of wayuse itself. -h and -v take no command.
const GLOBAL = {
    profile: {type: "string", multiple: true},
    "env-file": {type: "string", multiple: true},
    version: {type: "boolean", short: "v"},
    help: {type: "boolean", short: "h"},
} as const

const dispatch = async (command: string, args: string[], io: CLIIO): Promise<number> => {
    if (command === "help") return await runHelp(args, io)

    if (isCommand(command)) {
        if (soleOptionOf(args) !== "help") return await COMMANDS[command](args, withEnvFiles(io))
        io.stdout.write(usageOf(command))
        return 0
    }

    const other = packageOf(command)
    if (!other) throw new UsageError(`unknown command: ${command}`)
    return await runPackage(other, args, io)
}

// The command line apart from its errors, which runCLI() reports.
const runCommand = async (options: string[], command: string | undefined, args: string[], io: CLIIO): Promise<number> => {
    const global = parseArgs({args: options, options: GLOBAL}).values

    // A command takes its own -h or -v after itself.
    if (global.help) {
        if (global.version) throw new UsageError("--help takes no --version")
        if (command != null) throw new UsageError("--help takes no command")
        io.stdout.write(CLIENT_USAGE)
        return 0
    }

    if (global.version) {
        if (command != null) throw new UsageError("--version takes no command")
        io.stdout.write(`wayuse ${VERSION}\n`)
        return 0
    }

    // Nothing was asked, so the usage says what there is to ask.
    if (command == null) {
        io.stderr.write(CLIENT_USAGE)
        return EXIT_FAILURE
    }

    // Neither --help nor --version reads a file, so they answer without a file that is missing too.
    const envFiles = soleOptionOf(args) ? [] : [...(global.profile ?? []).map(name => profileFileOf(name, io.env)), ...global["env-file"] ?? []]
    return await dispatch(command, args, extendIO(io, {envFiles}))
}

// Where the help for a wrong command line is.
const helpFor = (command: string | undefined): string => {
    if (command === "help") return `Run "wayuse <command> --help" for one command.`
    return isCommand(command) ? `Run "wayuse ${command} --help" for its usage.` : `Run "wayuse --help" for the commands.`
}

/**
 * The command line with everything it touches passed in. CLI() below fills in the process's own.
 */
export const runCLI = async (args: string[], io: CLIIO): Promise<number> => {
    // Read ahead of a package, which is given only what follows its command.
    const at = optionsLength(args, GLOBAL)
    const [command, ...rest] = args.slice(at)

    try {
        return await runCommand(args.slice(0, at), command, rest, io)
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

        // As without a command, the usage says what there is to ask.
        if (error instanceof NoSubcommandError && isCommand(command)) {
            io.stderr.write(usageOf(command))
            return EXIT_FAILURE
        }

        // parseArgs reports an unknown option as a TypeError with a code of its own.
        if (error instanceof UsageError || (error instanceof TypeError && "code" in error)) {
            // The usage is long, and would push the reason off the screen.
            io.stderr.write(`${error.message}\nwayuse ${VERSION}. ${helpFor(command)}\n`)
            return EXIT_FAILURE
        }

        // Anything else is unforeseen, and is shown whole. Thrown on, it would end Node.js in 1, as a command run by exec may.
        io.stderr.write(`${inspect(error)}\n`)
        return EXIT_FAILURE
    }
}

// Node.js makes a pipe non-blocking at its first use, and ssh would leave it so to the commands that share the pipe.
export const CLI: typeof declared.CLI = ({args, env = process.env}) => runCLI(args, {
    env,
    get stdin() {
        return process.stdin
    },
    get stdout() {
        return process.stdout
    },
    get stderr() {
        return process.stderr
    },
})
