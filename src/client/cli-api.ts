import {parseArgs} from "node:util"
import type {WayuseClient} from "wayuse"
import {createClient} from "../api/api-client.ts"
import {formatOf} from "./cli-format.ts"
import {type CLIIO, type CommandHandler, UsageError, printJson, unknownCommand} from "./cli-io.ts"

type Client = WayuseClient.Client

// The port @wayuse/server listens on, published on the same host: what the sample container gives.
export const DEFAULT_URL = "http://127.0.0.1:9580/"

const OPTIONS = {
    format: {type: "string"},
} as const

/** The client of the server the environment names. */
export const clientOf = (io: CLIIO): Client => createClient({url: io.env.WAYUSE_URL || DEFAULT_URL, token: io.env.WAYUSE_JWT, fetch: io.fetch})

// The DOM declaration omits the headers supported by Node.js.
const NodeWebSocket = WebSocket as typeof WebSocket & {new(url: string, options: {headers: Record<string, string>}): WebSocket}

/** A WebSocket of the server, with the token the environment has. */
export const webSocketOf = (io: CLIIO, url: string): WebSocket => {
    const token = io.env.WAYUSE_JWT
    return new NodeWebSocket(url, {headers: token ? {authorization: `Bearer ${token}`} : {}})
}

const parseBasic = (group: string, args: string[], io: CLIIO) => {
    const {positionals, values} = parseArgs({args, allowPositionals: true, options: OPTIONS})
    const client = clientOf(io)
    formatOf([group, positionals[0]].filter(Boolean).join(" "), values.format)
    return {client, positionals}
}

/** The auth commands: inspecting token claims and issuing WebSocket tickets. */
export const authCommand: CommandHandler = async (args, io) => {
    const {client, positionals: [command]} = parseBasic("auth", args, io)
    if (command === "me") printJson(io, await client.getMe())
    else if (command === "ticket") printJson(io, await client.createAuthTicket())
    else throw unknownCommand("auth", command)
    return 0
}

/** Prints the configuration the image was built from. */
export const configCommand: CommandHandler = async (args, io) => {
    const {client, positionals} = parseBasic("config", args, io)
    if (positionals.length) throw new UsageError(`unknown command: ${["config", ...positionals].join(" ")}`)
    printJson(io, await client.getConfig())
    return 0
}

/** Prints the load and memory status of the host. */
export const statusCommand: CommandHandler = async (args, io) => {
    const {client, positionals} = parseBasic("status", args, io)
    if (positionals.length) throw new UsageError(`unknown command: ${["status", ...positionals].join(" ")}`)
    printJson(io, await client.getStatus())
    return 0
}
