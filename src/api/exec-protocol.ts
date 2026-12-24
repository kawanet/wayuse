// The messages of the WebSockets at /exec and /run, for the server and its clients alike. Web standards alone.

import type {WayuseClient} from "wayuse"

type ExecTty = WayuseClient.ExecTty

/** The first byte of a binary message says whose bytes follow. The channels are numbered as the file descriptors are. */
export const STDIN = 0
export const STDOUT = 1
export const STDERR = 2

/** The bytes of a channel as one binary message. */
export const frameOf = (channel: number, data: Uint8Array): Uint8Array<ArrayBuffer> => {
    const frame = new Uint8Array(data.byteLength + 1)
    frame[0] = channel
    frame.set(data, 1)
    return frame
}

// Within the winsize of the kernel, which holds each in 16 bits.
const isLength = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 0xffff

/** The size of a terminal a message gives, if it is one a terminal can have. */
export const sizeOf = (tty: unknown): ExecTty | undefined => {
    const {cols, rows} = {...(tty as object)} as Partial<ExecTty>
    if (isLength(cols) && isLength(rows)) return {cols, rows}
}
