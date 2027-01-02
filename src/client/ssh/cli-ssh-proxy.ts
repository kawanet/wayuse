import {parseArgs} from "node:util"
import {clientOf} from "../cli-api.ts"
import {type CommandHandler, EXIT_FAILURE, UsageError} from "../cli-io.ts"
import {type ExecInput, pipeInput} from "../exec/cli-exec-input.ts"

/** OpenSSH owns both ends of the pipe. Nothing else may reach STDOUT, including diagnostics. */
export const sshProxyCommand: CommandHandler = async (args, io) => {
    parseArgs({args, options: {}})
    const {stdin, stdout, stderr} = io
    if (!stdin || stdin.isTTY) throw new UsageError("use ssh-proxy as an SSH ProxyCommand")
    const url = clientOf(io).wsUrlOf("ssh")

    return new Promise<number>(resolve => {
        // No Authorization header, ticket or configuration request, even with a JWT in the profile.
        const ws = new WebSocket(url)
        ws.binaryType = "arraybuffer"
        let input: ExecInput | undefined
        let opened = false
        let closed = false
        let failed = false
        let pending = 0

        // A clean close can arrive before the last write to the SSH client completes.
        const settle = () => {
            if (failed || !closed || pending) return
            stdout.off?.("error", fail)
            resolve(0)
        }

        const fail = (error: Error) => {
            if (failed) return
            failed = true
            input?.stop()
            stderr.write(`ssh-proxy: ${error.message}\n`)
            ws.close()
            resolve(EXIT_FAILURE)
        }

        ws.addEventListener("open", () => {
            opened = true
            if (stdin.readableEnded) return ws.close()
            stdout.on?.("error", fail)
            input = pipeInput(ws, stdin, {high: 1024 * 1024, low: 256 * 1024, fail}, chunk => ws.send(chunk), () => ws.close())
        })

        ws.addEventListener("message", ({data}) => {
            if (failed) return
            if (typeof data === "string") return fail(new Error("expected SSH bytes"))
            // SSH manages its own channel windows. A broken peer must not queue unlimited output.
            const bytes = new Uint8Array(data as ArrayBuffer)
            if (pending + bytes.length > 16 * 1024 * 1024) return fail(new Error("SSH output buffer full"))
            pending += bytes.length
            stdout.write(bytes, error => {
                pending -= bytes.length
                if (error) return fail(error)
                settle()
            })
        })
        // An error after the open has a close event to tell of it.
        ws.addEventListener("error", () => {
            if (!opened) fail(new Error(`could not connect to ${url}`))
        })
        ws.addEventListener("close", ({code, wasClean}) => {
            if (!wasClean || (code !== 1000 && code !== 1005)) return fail(new Error(`${url} closed (${code})`))
            closed = true
            input?.stop()
            settle()
        })
    })
}
