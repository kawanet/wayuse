import type {IncomingMessage} from "node:http"
import type {Duplex} from "node:stream"
import type {AuthOptions} from "../jwt/jwt-verify.ts"
import type {ImageConfig} from "../terminal/image-config.ts"
import type {AuthTickets} from "./auth/auth-ticket.ts"
import {refuse} from "./auth/auth-upgrade.ts"
import {DEFAULT_CDP_ORIGIN, DEFAULT_OPENCODE_ORIGIN} from "./defaults.ts"
import {createExecHandler} from "./terminal/exec-handler.ts"
import {type Sshd, createSshHandler} from "./terminal/ssh-handler.ts"
import {createWayvncProxy} from "./wayvnc/wayvnc-proxy.ts"

export interface UpgradeOptions {
    /** The resolved configuration the image was built from. */
    config: ImageConfig
    auth: AuthOptions
    tickets: AuthTickets
    /** The port the wayvnc of HEADLESS-n listens on. */
    vncPort(n: number): number
    /** Default: Chrome in the same container. */
    cdpOrigin?: string
    /** Default: opencode in the same container. */
    opencodeOrigin?: string
    /** Default: the sshd of the image. */
    sshd?: Sshd
    log(message: string): void
    /** The milliseconds between the pings of each WebSocket. */
    keepAliveMsec?: number
}

/**
 * The handler of the HTTP server's "upgrade": a WebSocket never reaches the application, and is answered here by its path.
 */
export const createUpgradeHandler = async ({config, auth, tickets, vncPort, cdpOrigin = DEFAULT_CDP_ORIGIN, opencodeOrigin = DEFAULT_OPENCODE_ORIGIN, sshd, log, keepAliveMsec}: UpgradeOptions) => {
    const ssh = config.terminal?.ssh && createSshHandler({user: config.user.name, inheritContext: config.terminal.ssh.inheritContext, sshd, log, keepAliveMsec})
    // SSH checks its own keys. Every other WebSocket needs a token.
    if (config.auth === false) {
        return (req: IncomingMessage, socket: Duplex, head: Buffer): void => {
            if (ssh && req.url === "/ssh") return ssh(req, socket, head)
            refuse(socket, "404 Not Found")
        }
    }

    const vnc = createWayvncProxy({auth, tickets, vncPort, log, keepAliveMsec})
    const options = {auth, tickets, log, keepAliveMsec}
    const exec = config.terminal?.exec && await createExecHandler(options)
    const run = config.terminal?.run && await createExecHandler({...options, run: config.terminal.run})
    // Imported only in an image with Chrome, as apps-api.ts does for /app/chrome/.
    const devtools = config.apps.chrome && (await import("./chrome/devtools-proxy.ts")).createDevtoolsProxy({auth, tickets, cdpOrigin, log})
    const opencode = config.apps.opencode && (await import("./opencode/opencode-upgrade.ts")).createOpencodeUpgrade({opencodeOrigin, log})

    return (req: IncomingMessage, socket: Duplex, head: Buffer): void => {
        if (ssh && req.url === "/ssh") return ssh(req, socket, head)
        if (exec && req.url === "/exec") return exec(req, socket, head)
        if (run && req.url === "/run") return run(req, socket, head)
        if (devtools && req.url === "/app/chrome/devtools/browser") return devtools(req, socket, head)
        if (opencode && req.url?.startsWith("/x/opencode/")) return opencode(req, socket, head)
        // The relay reads the screen from the rest of the path, and answers 404 for one there is not.
        if (req.url?.startsWith("/wayvnc/")) return vnc(req, socket, head)
        refuse(socket, "404 Not Found")
    }
}
