// A server of /exec for the tests, and what a test needs to talk to it.

import http from "node:http"
import type net from "node:net"
import type {WayuseClient} from "wayuse"
import {resolveConfig} from "../build/config.ts"
import {type AuthTickets, createAuthTickets} from "../server/auth/auth-ticket.ts"
import {createUpgradeHandler} from "../server/upgrade.ts"
import {connect} from "./ws-client.ts"

// A command every host of the tests has: the Node.js that runs them.
export const node = (script: string): string[] => [process.execPath, "-e", script]

export interface Received {
    /** The bytes of each channel, joined. STDOUT and STDERR are two pipes, so their order is not kept. */
    channels: Record<number, string>
    exit?: WayuseClient.ExecExit
    close: {code: number, reason: string}
}

// Everything the server sends until it closes.
export const receive = (ws: WebSocket) => new Promise<Received>(resolve => {
    const channels: Record<number, string> = {}
    let exit: WayuseClient.ExecExit | undefined
    ws.addEventListener("message", ({data}) => {
        if (typeof data === "string") return void (exit = JSON.parse(data))
        const bytes = new Uint8Array(data as ArrayBuffer)
        channels[bytes[0]!] = (channels[bytes[0]!] ?? "") + Buffer.from(bytes.subarray(1)).toString()
    })
    ws.addEventListener("close", ({code, reason}) => resolve({channels, exit, close: {code, reason}}))
})

export const listen = async (handler: Awaited<ReturnType<typeof createUpgradeHandler>>) => {
    const server = http.createServer().on("upgrade", handler)
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
    const {port} = server.address() as net.AddressInfo
    return {server, origin: `127.0.0.1:${port}`}
}

export interface ExecServer {
    tickets: AuthTickets
    /** The access log of the server. */
    lines: string[]
    /** The host and port of the server. */
    origin: string
    /** Sends the command as the first message, and receives until the server closes. */
    exec(command: unknown): Promise<Received>
    close(): Promise<void>
}

export const createExecServer = async ({env}: {env?: NodeJS.ProcessEnv} = {}): Promise<ExecServer> => {
    const tickets = createAuthTickets()
    const lines: string[] = []
    const config = resolveConfig({terminal: {exec: {}}}, "wayuse.config.ts")
    const {server, origin} = await listen(await createUpgradeHandler({auth: {audience: "wayuse"}, config, tickets, vncPort: () => 9, log: line => lines.push(line), env}))

    return {
        tickets,
        lines,
        origin,
        exec: async command => {
            const ws = await connect(`ws://${origin}/exec`, ["v1.wayuse", `ticket.${tickets.issue()}`])
            const received = receive(ws)
            ws.send(JSON.stringify({command}))
            return received
        },
        close: async () => {
            server.closeAllConnections()
            await new Promise(resolve => server.close(resolve))
        },
    }
}
