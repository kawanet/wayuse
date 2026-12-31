import {parseArgs} from "node:util"
import type {WayuseClient} from "wayuse"
import {clientOf} from "./cli-api.ts"
import {formatOf} from "./cli-format.ts"
import {type CLIIO, type CommandHandler, UsageError, pointOf, printJson, sizeOf, unknownCommand, writeOutput} from "./cli-io.ts"

type Client = WayuseClient.Client

interface SlotValues {
    output?: string
    slot?: string
    button?: string
}

const OPTIONS = {
    format: {type: "string"},
    output: {type: "string", short: "o"},
    slot: {type: "string"},
    button: {type: "string"},
} as const

// As the server does for a window it opens: without a name, the first screen.
const slotIdOf = async (client: Client, id: string | undefined): Promise<string> => {
    if (id) return id
    const first = (await client.getSlots())[0]
    if (!first) throw new UsageError("the server has no screen")
    return first.id
}

const runSlot = async (client: Client, command: string | undefined, args: string[], values: SlotValues, io: CLIIO): Promise<void> => {
    if (command === "list") return printJson(io, await client.getSlots())

    const id = () => slotIdOf(client, values.slot)
    if (command === "show") return printJson(io, await client.getSlot(await id()))
    if (command === "capture") return writeOutput(io, values.output, await client.captureSlot(await id()))
    if (command === "clear") return printJson(io, await client.clearSlot(await id()))
    if (command === "click") return printJson(io, await client.clickSlot(await id(), {...pointOf(args, "slot click takes <x> <y>"), button: values.button}))

    // The ticket names no screen, so the URL of the WebSocket is what says which one.
    // A screen named here is asked for first, as the commands above ask for theirs, so one that is not there spends no ticket.
    if (command === "vnc") {
        const slot = values.slot ? (await client.getSlot(values.slot)).id : await id()
        return printJson(io, {url: client.wsUrlOf(`wayvnc/${encodeURIComponent(slot)}`), ...await client.createAuthTicket()})
    }

    if (command === "key") {
        const [keys] = args
        if (!keys) throw new UsageError("slot key takes the keys as one argument")
        return printJson(io, await client.keySlot(await id(), keys))
    }

    if (command === "resize") {
        const usage = "slot resize takes <width>x<height>"
        if (args.length !== 1) throw new UsageError(usage)
        const size = sizeOf(args[0]!, usage)
        return printJson(io, await client.resizeSlot(await id(), size))
    }

    throw unknownCommand("slot", command)
}

/** The slot commands, for inspecting and interacting with screens. */
export const slotCommand: CommandHandler = async (args, io) => {
    const {positionals: [command, ...rest], values} = parseArgs({args, allowPositionals: true, options: OPTIONS})
    const client = clientOf(io)
    formatOf(["slot", command].filter(Boolean).join(" "), values.format)
    await runSlot(client, command, rest, values, io)
    return 0
}
