import {serve} from "@hono/node-server"
import type * as declared from "@wayuse/server"
import {readFileSync} from "node:fs"
import type {ServerOptions} from "node:http"
import {parseArgs} from "node:util"
import {hasScreen} from "../config/features.ts"
import {DEFAULT_AUDIENCE} from "../jwt/jwt-format.ts"
import {parsePublicKey} from "../jwt/jwt-verify.ts"
import {outputsProblemOf} from "../screen/outputs.ts"
import type {ImageConfig} from "../terminal/image-config.ts"
import {terminalProblemOf} from "../terminal/terminal-problem.ts"
import {soleOptionOf} from "../utils/sole-option.ts"
import {createApp, defaultVncPort} from "./app.ts"
import {createAuthTickets} from "./auth/auth-ticket.ts"
import {closeOpenedTabs} from "./chrome/chrome-close.ts"
import {DEFAULT_CONFIG, DEFAULT_HTDOCS, DEFAULT_PORT} from "./defaults.ts"
import {createServerState} from "./state.ts"
import {createUnavailableApp} from "./unavailable.ts"
import {createUpgradeHandler} from "./upgrade.ts"
import {SERVER_USAGE} from "./usage.ts"
import {isWebSocket} from "./utils/is-websocket.ts"
import {stopOnSignal} from "./utils/stop-on-signal.ts"
import {VERSION} from "./version.ts"

const EXIT_USAGE = 2

// A tab left behind is worse than a server this much slower to end.
const STOP_TIMEOUT = 1000

/**
 * Why a server is out of service: it was given a key and its image checks no token, or the other way round.
 */
export const keyProblemOf = (auth: boolean | undefined, key: string | undefined): string | undefined => {
    if (auth === false && key) return "config.auth is false, and WAYUSE_JWT_PUBLIC_KEY is set: the image checks no token. Build it again, or leave the key out."
    if (auth !== false && !key) return "WAYUSE_JWT_PUBLIC_KEY is not set: the image checks tokens. Give it the key, or build it with auth: false."
}

/**
 * Why a server is out of service: the container was given a number of screens its image does not lay out.
 */
export const screenOutputsProblemOf = (screen: boolean, text: string | undefined): string | undefined => {
    // Empty, the start scripts take the image's own number, which its build has checked.
    if (!text) return
    // sway and seq read anything but decimal digits each in its own way.
    const outputs = /^\d+$/.test(text) ? Number(text) : text
    if (screen) return outputsProblemOf("WAYUSE_SCREEN_OUTPUTS", outputs)
    if (outputs !== 0) return "config.screen.outputs is 0, and WAYUSE_SCREEN_OUTPUTS is set: the image has no screen. Build it again, or leave the number out."
}

// The exit code comes only once the server is closed: until then the process is the server.
const closed = (server: ReturnType<typeof serve>): Promise<number> => new Promise((resolve, reject) => {
    server.on("close", () => resolve(0))
    server.on("error", reject)
})

class UsageError extends Error {
}

const readArgs = (args: string[]) => {
    const {values} = parseArgs({
        args,
        options: {
            port: {type: "string", short: "p", default: String(DEFAULT_PORT)},
            config: {type: "string", short: "c", default: DEFAULT_CONFIG},
            htdocs: {type: "string", default: DEFAULT_HTDOCS},
        },
    })

    // Number() would also read 0x50 or an empty string, neither of which is a port.
    if (!/^\d+$/.test(values.port) || Number(values.port) > 65535) throw new UsageError(`--port takes 0 to 65535: ${values.port}`)

    return {...values, port: Number(values.port)}
}

export const CLI: typeof declared.CLI = async ({args}) => {
    const sole = soleOptionOf(args)
    if (sole === "help") {
        process.stdout.write(SERVER_USAGE)
        return 0
    }

    if (sole === "version") {
        process.stdout.write(`@wayuse/server ${VERSION}\n`)
        return 0
    }

    let options: ReturnType<typeof readArgs>

    try {
        options = readArgs(args)
    } catch (error) {
        process.stderr.write(`${(error as Error).message}\n@wayuse/server ${VERSION}. Run "wayuse-server --help" for the options.\n`)
        return EXIT_USAGE
    }

    const config = JSON.parse(readFileSync(options.config, "utf8")) as ImageConfig
    const {WAYUSE_JWT_PUBLIC_KEY, WAYUSE_SCREEN_OUTPUTS} = process.env

    const listen = (fetch: Parameters<typeof serve>[0]["fetch"], serverOptions?: ServerOptions) => serve({fetch, port: options.port, serverOptions}, ({port}) => {
        process.stderr.write(`@wayuse/server ${VERSION} http://localhost:${port}/ok\n`)
    })

    // An image has to agree with itself and with the container it runs in. Nothing of the application is built: whoever asks gets the reason.
    const problem = terminalProblemOf(config) ?? keyProblemOf(config.auth !== false, WAYUSE_JWT_PUBLIC_KEY) ?? screenOutputsProblemOf(hasScreen(config), WAYUSE_SCREEN_OUTPUTS)
    if (problem) {
        process.stderr.write(`${problem}\n`)
        return closed(listen(createUnavailableApp(problem, process.stderr).fetch))
    }

    const publicKey = WAYUSE_JWT_PUBLIC_KEY ? parsePublicKey(WAYUSE_JWT_PUBLIC_KEY) : undefined
    if (!publicKey) process.stderr.write("config.auth is false: HTTP APIs are open, JWT-protected WebSockets are disabled\n")

    // auth false has no audience, nor does the configuration of an earlier build.
    const auth = {publicKey, audience: (config.auth && config.auth.audience) || DEFAULT_AUDIENCE}
    const tickets = createAuthTickets()
    const log = (message: string) => void process.stderr.write(`${message}\n`)
    const state = createServerState(log)
    const runtimeDir = process.env.XDG_RUNTIME_DIR ?? ""
    const app = await createApp({config, stderr: process.stderr, auth, runtimeDir, tickets, state, htdocsDir: options.htdocs})

    // Made before the port opens, so a client that finds /ok answered finds the WebSockets too.
    const upgrade = await createUpgradeHandler({config, auth, tickets, vncPort: defaultVncPort, runtimeDir, state, log})

    // Any other upgrade goes to the application, as a request like the rest.
    const server = listen(app.fetch, {shouldUpgradeCallback: isWebSocket})

    server.on("upgrade", upgrade)

    // No client can name the tabs of a server that has gone, so they are not left in Chrome.
    stopOnSignal(() => closeOpenedTabs({...state, log}), STOP_TIMEOUT)

    return closed(server)
}
