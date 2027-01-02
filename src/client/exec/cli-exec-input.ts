// The STDIN of exec, sent while the command and the WebSocket keep up with it.

import type {WayuseClient} from "wayuse"
import {STDIN, frameOf} from "../../api/exec-protocol.ts"
import type {Input} from "../cli-io.ts"

const EOF = JSON.stringify({eof: true} satisfies WayuseClient.ExecEof)

// The standard WebSocket tells no drain, so one that holds much unsent is looked at again this often.
const POLL_MS = 10

/** What the input takes of a WebSocket. */
export interface InputSocket {
    readonly readyState: number
    readonly bufferedAmount: number
    send(data: string | Uint8Array<ArrayBuffer>): void
}

export interface ExecInputOptions {
    /** The bytes unsent on the WebSocket, above which the input waits. */
    high: number
    /** The bytes unsent, at or below which it goes on. */
    low: number
    /** Reads a terminal as well, for --tty. */
    terminal?: boolean
    /** Ends exec for an input that cannot be read. */
    fail(error: Error): void
}

export interface ExecInput {
    /** Follows a pause the server asks for. */
    hold(pause: boolean): void
    /** Leaves the input alone, once exec has ended. */
    stop(): void
}

/**
 * Sends the input on the WebSocket, and then its end.
 */
export const sendInput = (ws: InputSocket, input: Input | undefined, {high, low, terminal, fail}: ExecInputOptions): ExecInput => {
    // A terminal is left alone without --tty. Read, it would stop a job in the background, and take what is typed.
    if (!input || (input.isTTY && !terminal) || input.readableEnded) {
        ws.send(EOF)
        return {hold: () => 0, stop: () => 0}
    }

    return pipeInput(ws, input, {high, low, fail}, chunk => ws.send(frameOf(STDIN, chunk)), () => ws.send(EOF))
}

/** Keep a pipe in step with the WebSocket, leaving message framing and EOF to the caller. */
export const pipeInput = (ws: InputSocket, input: Input, {high, low, fail}: ExecInputOptions, send: (data: Uint8Array<ArrayBuffer>) => void, onEnd: () => void): ExecInput => {
    let held = false
    let full = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const update = () => void (held || full ? input.pause() : input.resume())

    const poll = () => {
        full = ws.bufferedAmount > low
        timer = full ? setTimeout(poll, POLL_MS) : undefined
        update()
    }

    // A closing WebSocket drops what is sent, and counts none of it. Read on, the input would run unheld.
    const onData = (chunk: Uint8Array<ArrayBuffer>) => {
        if (ws.readyState !== WebSocket.OPEN) return stop()
        send(chunk)
        if (full || ws.bufferedAmount <= high) return
        full = true
        update()
        timer = setTimeout(poll, POLL_MS)
    }

    const stop = () => {
        clearTimeout(timer)
        input.off("data", onData)
        input.off("end", onEnd)
        input.off("error", fail)
        input.pause()
    }

    input.on("data", onData)
    input.on("end", onEnd)
    input.on("error", fail)

    return {
        hold: pause => {
            held = pause
            update()
        },
        stop,
    }
}
