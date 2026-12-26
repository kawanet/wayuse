// A command run in a terminal. Only an image with terminal has node-pty, and only its server imports this file.

import {type IPty, spawn} from "node-pty"
import {accessSync, closeSync, constants, openSync, statSync} from "node:fs"
import {constants as osConstants} from "node:os"
import {delimiter, resolve} from "node:path"
import type {WayuseClient} from "wayuse"
import type {WebSocket} from "ws"
import {STDIN, STDOUT, frameOf, sizeOf} from "../../api/exec-protocol.ts"
import {type ExecRunOptions, controlOf, failureOf} from "./exec-run.ts"

type ExecExit = WayuseClient.ExecExit
type ExecRequest = WayuseClient.ExecRequest
type ExecTty = WayuseClient.ExecTty

// As a terminal emulator of today. The client's own may be one the image has no terminfo for.
const TERM = "xterm-256color"

// How long a command may have been gone before the server reads the last of its output.
const WATCH_MS = 50

// As execvp(3) would fail, which node-pty tells only in the output: ENOENT for no file of the name, and EACCES for one that cannot run.
// A relative path is found from the cwd of the command, as execvp(3) finds it after node-pty has entered there.
const errnoOf = (file: string, env: NodeJS.ProcessEnv, cwd = "."): string | undefined => {
    const paths = file.includes("/") ? [resolve(cwd, file)] : (env.PATH ?? "").split(delimiter).map(dir => resolve(cwd, dir, file))
    let errno = "ENOENT"
    for (const path of paths) {
        try {
            accessSync(path, constants.X_OK)
            if (statSync(path).isFile()) return
            errno = "EACCES"
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === "EACCES") errno = "EACCES"
        }
    }
    return errno
}

// node-pty has these on Linux and macOS, though its types do not show them.
interface UnixPty extends IPty {
    /** The terminal the command has, such as /dev/pts/3. */
    readonly ptsName: string
    /** Closes the terminal, and the system hangs up on the group in front of it. */
    destroy(): void
}

// As script(1) does, the server holds the terminal open too, so the output a command leaves at its end stays to be read.
const holdOf = ({ptsName}: UnixPty): number | undefined => {
    try {
        return openSync(ptsName, constants.O_RDWR | constants.O_NOCTTY)
    } catch {
        // left to node-pty alone
    }
}

// node-pty has taken the command once it has ended, and the pid is then gone.
const isGone = (pid: number): boolean => {
    try {
        process.kill(pid, 0)
        return false
    } catch {
        return true
    }
}

// node-pty throws for a terminal it has closed.
const resize = (pty: IPty, {cols, rows}: ExecTty): void => {
    try {
        pty.resize(cols, rows)
    } catch {
        // closed already
    }
}

const signalOf = (signal: number): string | undefined => Object.entries(osConstants.signals).find(([, number]) => number === signal)?.[0]

/** Runs the command in a terminal of the size given. Its STDOUT and STDERR are the terminal, and come on the channel of STDOUT. */
export const runWithPty = (ws: WebSocket, {command: [file, ...args], cwd}: ExecRequest, {cols, rows}: ExecTty, {log, env = process.env}: ExecRunOptions): void => {
    const started = Date.now()

    let exit: ExecExit | undefined
    const end = (result: ExecExit) => {
        if (exit) return
        exit = result
        log(`exec ${file} exited ${result.signal ?? result.code} ${Date.now() - started} ms`)
        ws.send(JSON.stringify(result))
        ws.close(1000)
    }

    // The error spawn() of node:child_process gives, so the run with pipes tells it alike.
    const errno = errnoOf(file!, env, cwd)
    if (errno) return end(failureOf(file!, Object.assign(new Error(`spawn ${file} ${errno}`), {code: errno}), cwd))

    // As spawn() of node:child_process does, leave a variable that is undefined unset. node-pty would set it to the word.
    let pty: UnixPty
    try {
        pty = spawn(file!, args, {name: TERM, cols, rows, cwd, encoding: null, env: Object.fromEntries(Object.entries(env).filter(([, value]) => value != null))}) as UnixPty
    } catch (error) {
        return end(failureOf(file!, error as NodeJS.ErrnoException, cwd))
    }

    let terminal = holdOf(pty)
    const release = () => {
        if (terminal != null) closeSync(terminal)
        terminal = undefined
    }

    // Until the command is gone, a chunk waits for the one before it to be written out, and for the client to let it go on.
    let pausing = false
    let held = false
    let gone = false
    const resume = () => {
        held = false
        pty.resume()
    }
    pty.onData((chunk: string | Buffer) => {
        if (!gone) pty.pause()
        ws.send(frameOf(STDOUT, chunk as Buffer), error => {
            if (error || gone) return
            if (pausing) held = true
            else resume()
        })
    })

    // node-pty tells the end only after reading the terminal to its end, and closes it soon after the command is gone. So the command is looked at, and the rest read at once.
    const watch = setInterval(() => {
        if (!isGone(pty.pid)) return
        clearInterval(watch)
        gone = true
        resume()
        release()
    }, WATCH_MS)

    // The keys go to the terminal, which echoes them. A terminal has no end of its STDIN, and a client with none has nothing to type.
    ws.on("message", (data, isBinary) => {
        if (isBinary) {
            const bytes = data as Buffer
            if (bytes[0] === STDIN) pty.write(bytes.subarray(1))
            return
        }
        const {pause, tty} = controlOf(String(data))
        const size = sizeOf(tty)
        // A terminal closes soon after the command is gone, and its number may then be another's.
        if (size && !gone) resize(pty, size)
        if (typeof pause !== "boolean") return
        pausing = pause
        if (!pausing && held) resume()
    })

    pty.onExit(({exitCode, signal}) => {
        clearInterval(watch)
        release()
        end(signal ? {code: 128 + signal, signal: signalOf(signal)} : {code: exitCode})
    })

    // A client that leaves closes the terminal, and the system hangs up on the group in front of it, as when a terminal emulator closes.
    ws.on("close", () => {
        if (exit) return
        clearInterval(watch)
        release()
        pty.destroy()
    })
}
