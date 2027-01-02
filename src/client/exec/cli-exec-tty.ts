// The terminal of wayuse exec --tty, which the command in the container takes as its own.

import {spawnSync} from "node:child_process"
import type {WayuseClient} from "wayuse"
import {sizeOf} from "../../api/exec-protocol.ts"
import type {CLIIO, Output} from "../cli-io.ts"

type ExecTty = WayuseClient.ExecTty

// As a terminal opens by default. An output that tells no size, such as a file, is given this one.
const DEFAULT_TTY: ExecTty = {cols: 80, rows: 24}

const ttyOf = ({columns, rows}: Output): ExecTty | undefined => sizeOf({cols: columns, rows})

export interface ExecTerminal {
    /** The size of this terminal, which the command starts with. */
    readonly size: ExecTty
    /** Gives the terminal back as it was. */
    close(): void
}

/**
 * Takes this terminal for the command: each key goes to it as it is, and each new size is told back.
 */
export const openTerminal = ({stdin, stdout}: CLIIO, resize: (size: ExecTty) => void): ExecTerminal => {
    // Ctrl-C and the like are keys of the command, as with ssh. The terminal in the container makes signals of them.
    stdin?.setRawMode?.(true)
    // The raw mode of Node.js still adds a return to each newline, and vim moves down with a bare one. stty turns that off, as docker does.
    if (stdin?.fd != null) spawnSync("stty", ["-opost"], {stdio: [stdin.fd, "ignore", "ignore"]})

    const onResize = () => {
        const size = ttyOf(stdout)
        if (size) resize(size)
    }
    stdout.on?.("resize", onResize)

    return {
        size: ttyOf(stdout) ?? DEFAULT_TTY,
        close: () => {
            stdout.off?.("resize", onResize)
            stdin?.setRawMode?.(false)
        },
    }
}
