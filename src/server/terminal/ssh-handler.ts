import {type ChildProcessByStdio, spawn} from "node:child_process"
import type {IncomingMessage} from "node:http"
import {homedir} from "node:os"
import {join} from "node:path"
import type {Duplex, Readable, Writable} from "node:stream"
import {WebSocketServer} from "ws"
import {BUILT_KEYS_FILE, GIVEN_KEYS_FILE} from "../../terminal/ssh-keys.ts"
import {refuse} from "../auth/auth-upgrade.ts"
import {keepAlive} from "../utils/keep-alive.ts"

// In inetd mode there is no listening sshd to enforce MaxStartups before authentication.
const MAX_CONNECTIONS = 64

/** Starts the sshd of one connection. Its STDERR is the log of the server. */
export type Sshd = (args: string[]) => ChildProcessByStdio<Writable, Readable, null>

export interface SshHandlerOptions {
    /** The only user sshd lets in. */
    user: string
    /** Whether sessions start with the environment and the directory of this process. */
    inheritContext?: boolean
    /** Default: the sshd of the image. */
    sshd?: Sshd
    log(message: string): void
    /** The milliseconds between the pings of each WebSocket. */
    keepAliveMsec?: number
}

const imageSshd: Sshd = args => spawn("/usr/sbin/sshd", args, {stdio: ["pipe", "pipe", "inherit"]})

/** One SSH transport per WebSocket. Only sshd reads the SSH protocol and authenticates the user. */
export const createSshHandler = ({user, inheritContext, sshd = imageSshd, log, keepAliveMsec}: SshHandlerOptions) => {
    const wss = new WebSocketServer({noServer: true, maxPayload: 1024 * 1024})
    const key = join(homedir(), ".config", "wayuse", "ssh", "ssh_host_ed25519_key")
    const args = [
        "-i", "-e", "-f", "/dev/null", "-h", key,
        "-o", `AllowUsers=${user}`,
        "-o", "AuthenticationMethods=publickey",
        // One option holds every file. sshd takes the first of a repeated option and drops the rest.
        "-o", `AuthorizedKeysFile=.ssh/authorized_keys ${BUILT_KEYS_FILE} ${GIVEN_KEYS_FILE}`,
    ]
    // ForceCommand runs SFTP too, and it can start only a program.
    if (inheritContext) args.push("-o", "Subsystem=sftp /usr/lib/openssh/sftp-server", "-o", `ForceCommand=/opt/wayuse/bin/ssh-session.sh ${process.pid}`)
    else args.push("-o", "Subsystem=sftp internal-sftp")

    return (req: IncomingMessage, socket: Duplex, head: Buffer): void => {
        if (req.headers["sec-websocket-protocol"]) return refuse(socket, "400 Bad Request")
        if (wss.clients.size >= MAX_CONNECTIONS) return refuse(socket, "503 Service Unavailable")
        wss.handleUpgrade(req, socket, head, ws => {
            keepAlive(ws, keepAliveMsec)
            ws.on("error", error => log(`ssh ${error}`))
            const child = sshd(args)
            const fail = (error: Error) => {
                log(`ssh ${error}`)
                ws.close(1011, "sshd failed")
            }
            child.on("error", fail)
            child.stdin.on("error", fail)
            child.stdout.on("error", fail)

            ws.on("message", (data, binary) => {
                if (!binary) return ws.close(1003, "Expected SSH bytes")
                if (!child.stdin.write(data)) ws.pause()
            })
            child.stdin.on("drain", () => ws.resume())

            child.stdout.on("data", (chunk: Buffer) => {
                child.stdout.pause()
                ws.send(chunk, error => {
                    if (error) return ws.terminate()
                    child.stdout.resume()
                })
            })
            child.on("close", code => ws.close(code === 0 ? 1000 : 1011))
            ws.on("close", () => {
                child.stdin.destroy()
                child.stdout.destroy()
                child.kill()
            })
        })
    }
}
