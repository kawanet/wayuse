import {text} from "node:stream/consumers"
import {parseArgs} from "node:util"
import type {WayuseClient} from "wayuse"
import {clientOf} from "./cli-api.ts"
import {type Format, formatOf} from "./cli-format.ts"
import {type CLIIO, type CommandHandler, UsageError, printJson, unknownCommand} from "./cli-io.ts"

const OPTIONS = {
    format: {type: "string"},
} as const

const runClipboard = async (client: WayuseClient.Client, command: string | undefined, args: string[], values: {format?: Format}, io: CLIIO): Promise<void> => {
    // By default the text itself rather than JSON: it is what a shell pipes on.
    if (command === "get") {
        const got = await client.getClipboard()
        return values.format === "json" ? printJson(io, got) : void io.stdout.write(got)
    }

    // The text is read and not given as an argument, where a password would show in the list of processes.
    if (command === "set") {
        if (args.length || !io.stdin || io.stdin.isTTY) throw new UsageError("clipboard set takes the text on STDIN, and no argument")
        return void await client.setClipboard(await text(io.stdin))
    }

    throw unknownCommand("clipboard", command)
}

/** The clipboard commands: reading and writing the host clipboard text. */
export const clipboardCommand: CommandHandler = async (args, io) => {
    const {positionals: [command, ...rest], values} = parseArgs({args, allowPositionals: true, options: OPTIONS})
    const client = clientOf(io)
    const format = formatOf(["clipboard", command].filter(Boolean).join(" "), values.format)
    await runClipboard(client, command, rest, {format}, io)
    return 0
}
