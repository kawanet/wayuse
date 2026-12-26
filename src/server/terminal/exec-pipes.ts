import {type ChildProcessByStdio, spawn} from "node:child_process"
import {constants} from "node:os"
import type {Readable, Writable} from "node:stream"
import type {WayuseClient} from "wayuse"
import type {WebSocket} from "ws"
import {STDERR, STDIN, STDOUT, frameOf} from "../../api/exec-protocol.ts"
import {createOutputFlow} from "../../terminal/output-flow.ts"
import {type ExecRunOptions, controlOf, failureOf} from "./exec-run.ts"

type ExecExit = WayuseClient.ExecExit
type ExecPause = WayuseClient.ExecPause
type ExecRequest = WayuseClient.ExecRequest

// As the CLI has for its output. The low mark keeps the pipe busy while the client hears it may go on.
const HIGH_WATER = 1024 * 1024
const LOW_WATER = 256 * 1024

/** Runs the command with a pipe for each of its STDIN, STDOUT and STDERR. */
export const runWithPipes = (ws: WebSocket, {command: [file, ...args], cwd}: ExecRequest, {log, env = process.env}: ExecRunOptions): void => {
    const started = Date.now()

    // A failure to start comes as an error and then as a close, and only the first is told.
    let exit: ExecExit | undefined
    const end = (result: ExecExit) => {
        if (exit) return
        exit = result
        log(`exec ${file} exited ${result.signal ?? result.code} ${Date.now() - started} ms`)
        ws.send(JSON.stringify(result))
        ws.close(1000)
    }

    // Arguments too long for the system are thrown rather than emitted, and would end the server.
    // PWD tells the cwd, as it does in a terminal.
    let child: ChildProcessByStdio<Writable, Readable, Readable>
    try {
        child = spawn(file!, args, {stdio: ["pipe", "pipe", "pipe"], detached: true, cwd, env: {...env, ...(cwd != null && {PWD: cwd})}})
    } catch (error) {
        return end(failureOf(file!, error as NodeJS.ErrnoException, cwd))
    }

    // A chunk waits for the one before it to be written out, so a slow client slows the command rather than fills the memory.
    let pausing = false
    const held = new Set<Readable>()
    const forward = (stream: Readable, channel: number) => stream.on("data", (chunk: Buffer) => {
        stream.pause()
        ws.send(frameOf(channel, chunk), error => {
            if (error) return
            if (pausing) held.add(stream)
            else stream.resume()
        })
    })
    forward(child.stdout, STDOUT)
    forward(child.stderr, STDERR)

    // A command that ends or closes its STDIN first makes a write fail with EPIPE. Without a listener, it would end the server.
    child.stdin.on("error", () => 0)

    // The client is asked for a pause while the command is slow to read its STDIN, as the client asks for the output.
    const input = createOutputFlow({
        high: HIGH_WATER,
        low: LOW_WATER,
        pause: () => ws.send(JSON.stringify({pause: true} satisfies ExecPause)),
        resume: () => ws.send(JSON.stringify({pause: false} satisfies ExecPause)),
    })

    // The STDIN goes to the command until its end, or until the command closes it. The rest is dropped.
    const toStdin = (bytes: Buffer) => {
        if (bytes[0] !== STDIN || !child.stdin.writable) return
        const chunk = bytes.subarray(1)
        child.stdin.write(chunk, input(chunk.byteLength))
    }

    // While the client asks for a pause, the pipe fills, and the command waits at its write.
    ws.on("message", (data, isBinary) => {
        if (isBinary) return toStdin(data as Buffer)
        const {pause, eof} = controlOf(String(data))
        if (eof === true) child.stdin.end()
        if (typeof pause !== "boolean") return
        pausing = pause
        if (pausing) return
        for (const stream of held) stream.resume()
        held.clear()
    })

    child.on("error", error => end(failureOf(file!, error, cwd)))
    child.on("close", (code, signal) => end(signal ? {code: 128 + constants.signals[signal], signal} : {code: code ?? 0}))

    // A client that leaves hangs up on the group the command is started in, and closes its pipes, as a closed terminal does.
    ws.on("close", () => {
        if (exit) return
        try {
            process.kill(-child.pid!, "SIGHUP")
        } catch {
            // the group has no process left
        }
        child.stdin.destroy()
        child.stdout.destroy()
        child.stderr.destroy()
    })
}
