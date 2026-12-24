import {parseArgs} from "node:util"
import {clientOf} from "./cli-api.ts"
import {type ExecInput, pipeInput} from "./cli-exec-input.ts"
import {type CommandHandler, ENV_FILE_OPTION, EXIT_FAILURE, UsageError} from "./cli-io.ts"
import {withEnvFiles} from "./cli-profile.ts"

/** OpenSSH owns both ends of the pipe. Nothing else may reach STDOUT, including diagnostics. */
export const sshProxyCommand: CommandHandler = async (args, io) => {
    const {values} = parseArgs({args, options: ENV_FILE_OPTION})
    const {stdin, stdout, stderr} = io
    if (!stdin || stdin.isTTY) throw new UsageError("use ssh-proxy as an SSH ProxyCommand")
    const url = clientOf(withEnvFiles(io, values["env-file"])).wsUrlOf("ssh")

    return new Promise<number>(resolve => {
        // No Authorization header, ticket or configuration request, even with a JWT in the profile.
        const ws = new WebSocket(url)
        ws.binaryType = "arraybuffer"
        let input: ExecInput | undefined
        let done = false
        let pending = 0

        const finish = (message?: string) => {
            if (done) return
            done = true
            input?.stop()
            if (!pending) stdout.off?.("error", fail)
            if (message) stderr.write(`ssh-proxy: ${message}\n`)
            resolve(message ? EXIT_FAILURE : 0)
        }

        const fail = (error: Error) => {
            finish(error.message)
            ws.close()
        }

        ws.addEventListener("open", () => {
            if (stdin.readableEnded) return ws.close()
            stdout.on?.("error", fail)
            input = pipeInput(ws, stdin, {high: 1024 * 1024, low: 256 * 1024, fail}, chunk => ws.send(chunk), () => ws.close())
        })

        ws.addEventListener("message", ({data}) => {
            if (done) return
            if (typeof data === "string") return fail(new Error("expected SSH bytes"))
            // SSH manages its own channel windows. A broken peer must not queue unlimited output.
            const bytes = new Uint8Array(data as ArrayBuffer)
            if (pending + bytes.length > 16 * 1024 * 1024) return fail(new Error("SSH output buffer full"))
            pending += bytes.length
            stdout.write(bytes, error => {
                pending -= bytes.length
                if (done && !pending && !error) stdout.off?.("error", fail)
            })
        })
        ws.addEventListener("error", () => finish(`could not connect to ${url}`))
        ws.addEventListener("close", ({code, wasClean}) => {
            finish(wasClean && (code === 1000 || code === 1005) ? undefined : `${url} closed (${code})`)
        })
    })
}
