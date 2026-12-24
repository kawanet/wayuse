// A command in a terminal of the console, over the WebSocket of /run. It touches neither the page nor xterm.js, so a test runs it in Node.js.

import type {WayuseClient} from "wayuse"
import {STDERR, STDIN, STDOUT, frameOf} from "../api/exec-protocol.ts"
import {createOutputFlow} from "../terminal/output-flow.ts"

type ExecExit = WayuseClient.ExecExit
type ExecPause = WayuseClient.ExecPause
type ExecResize = WayuseClient.ExecResize

// The bytes xterm.js has yet to draw, above which the server is asked to hold the output. Low, so a Ctrl-C shows soon after a flood.
const HIGH_WATER = 256 * 1024
const LOW_WATER = 64 * 1024

interface Disposable {
    dispose(): void
}

/** What a session takes of a terminal, as the Terminal of xterm.js has it. */
export interface SessionTerminal {
    readonly cols: number
    readonly rows: number
    write(data: Uint8Array, callback?: () => void): void
    onData(listener: (data: string) => void): Disposable
    onBinary(listener: (data: string) => void): Disposable
    onResize(listener: (size: {cols: number, rows: number}) => void): Disposable
}

export interface TerminalSessionOptions {
    url: string
    protocols: string[]
    request: {run: string} | {command: string[]}
    term: SessionTerminal
    /** Called once the WebSocket is open, as the command starts. */
    onOpen?(): void
    /** Ends the session when it aborts, as when the page leaves. A signal aborted already starts nothing. */
    signal?: AbortSignal
}

/**
 * Runs the command in a terminal of the size of this one, and resolves to how it ended, or to nothing when the WebSocket closes before then.
 */
export const runInTerminal = ({url, protocols, request, term, onOpen, signal}: TerminalSessionOptions) => new Promise<ExecExit | undefined>(resolve => {
    if (signal?.aborted) return resolve(undefined)

    const ws = new WebSocket(url, protocols)
    ws.binaryType = "arraybuffer"
    const encoder = new TextEncoder()
    let exit: ExecExit | undefined

    // What is typed before the WebSocket opens, or after it closes, goes nowhere.
    const send = (data: string | Uint8Array<ArrayBuffer>) => {
        if (ws.readyState === WebSocket.OPEN) ws.send(data)
    }

    const flow = createOutputFlow({
        high: HIGH_WATER,
        low: LOW_WATER,
        pause: () => send(JSON.stringify({pause: true} satisfies ExecPause)),
        resume: () => send(JSON.stringify({pause: false} satisfies ExecPause)),
    })

    const listeners = [
        term.onData(data => send(frameOf(STDIN, encoder.encode(data)))),
        // Some reports of the mouse are bytes that are no UTF-8, one to a character.
        term.onBinary(data => send(frameOf(STDIN, Uint8Array.from(data, char => char.charCodeAt(0))))),
        term.onResize(({cols, rows}) => send(JSON.stringify({tty: {cols, rows}} satisfies ExecResize))),
    ]

    ws.addEventListener("open", () => {
        ws.send(JSON.stringify({...request, tty: {cols: term.cols, rows: term.rows}} satisfies WayuseClient.ExecRequest | WayuseClient.RunRequest))
        onOpen?.()
    })

    // The last text tells how the command ended.
    ws.addEventListener("message", ({data}) => {
        if (typeof data === "string") {
            const {code, ...rest} = {...JSON.parse(data)} as Partial<ExecExit>
            if (typeof code === "number") exit = {code, ...rest}
            return
        }
        const bytes = new Uint8Array(data as ArrayBuffer)
        if (bytes[0] !== STDOUT && bytes[0] !== STDERR) return
        const chunk = bytes.subarray(1)
        term.write(chunk, flow(chunk.byteLength))
    })

    let ended = false
    const end = () => {
        if (ended) return
        ended = true
        ws.close()
        for (const listener of listeners) listener.dispose()
        resolve(exit)
    }

    // Node.js's WebSocket tells a refused upgrade by its error alone. A browser's closes after it.
    ws.addEventListener("error", end)
    ws.addEventListener("close", end)
    signal?.addEventListener("abort", end)
})

/** What the page says once the terminal has ended, before returning to the choices. */
export const endLineOf = (exit: ExecExit | undefined): string => {
    if (!exit) return "Disconnected · click to choose a command"
    const signal = exit.signal ? ` (${exit.signal})` : ""
    return `Exited with ${exit.code}${signal} · click to choose a command`
}
