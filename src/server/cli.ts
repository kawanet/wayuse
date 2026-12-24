import {serve} from "@hono/node-server"
import type * as declared from "@wayuse/server"
import {readFileSync} from "node:fs"
import {parseArgs} from "node:util"
import {DEFAULT_AUDIENCE} from "../jwt/jwt-format.ts"
import {parsePublicKey} from "../jwt/jwt-verify.ts"
import {outputsProblemOf} from "../screen/outputs.ts"
import type {ImageConfig} from "../terminal/image-config.ts"
import {terminalProblemOf} from "../terminal/terminal-problem.ts"
import {EnvFileError, loadEnvFiles} from "../utils/env-file.ts"
import {createApp, defaultVncPort} from "./app.ts"
import {createAuthTickets} from "./auth/auth-ticket.ts"
import {DEFAULT_CONFIG, DEFAULT_HTDOCS, DEFAULT_PORT} from "./defaults.ts"
import {createUnavailableApp} from "./unavailable.ts"
import {createUpgradeHandler} from "./upgrade.ts"
import {SERVER_USAGE} from "./usage.ts"
import {VERSION} from "./version.ts"

const EXIT_USAGE = 2
const EXIT_FAILURE = 1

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
export const screenOutputsProblemOf = (text: string | undefined): string | undefined => {
    // Empty, the start scripts take the image's own number, which its build has checked.
    if (!text) return
    // sway and seq read anything but decimal digits each in its own way.
    return outputsProblemOf("WAYUSE_SCREEN_OUTPUTS", /^\d+$/.test(text) ? Number(text) : text)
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
            "env-file": {type: "string", multiple: true},
            version: {type: "boolean", short: "v"},
            help: {type: "boolean", short: "h"},
        },
    })

    // Number() would also read 0x50 or an empty string, neither of which is a port.
    if (!/^\d+$/.test(values.port) || Number(values.port) > 65535) throw new UsageError(`--port takes 0 to 65535: ${values.port}`)

    return {...values, port: Number(values.port)}
}

export const CLI: typeof declared.CLI = async ({args}) => {
    let options: ReturnType<typeof readArgs>

    try {
        options = readArgs(args)
    } catch (error) {
        process.stderr.write(`${(error as Error).message}\n${SERVER_USAGE}`)
        return EXIT_USAGE
    }

    if (options.help) {
        process.stdout.write(SERVER_USAGE)
        return 0
    }

    if (options.version) {
        process.stdout.write(`@wayuse/server ${VERSION}\n`)
        return 0
    }

    // Ahead of the keys below, which the environment of the container carries.
    try {
        loadEnvFiles(options["env-file"], process.env)
    } catch (error) {
        if (!(error instanceof EnvFileError)) throw error
        process.stderr.write(`${error.message}\n`)
        return EXIT_FAILURE
    }

    const config = JSON.parse(readFileSync(options.config, "utf8")) as ImageConfig
    const {WAYUSE_JWT_PUBLIC_KEY, WAYUSE_SCREEN_OUTPUTS} = process.env

    const listen = (fetch: Parameters<typeof serve>[0]["fetch"]) => serve({fetch, port: options.port}, ({port}) => {
        process.stderr.write(`@wayuse/server ${VERSION} http://localhost:${port}/ok\n`)
    })

    // An image has to agree with itself and with the container it runs in. Nothing of the application is built: whoever asks gets the reason.
    const problem = terminalProblemOf(config) ?? keyProblemOf(config.auth !== false, WAYUSE_JWT_PUBLIC_KEY) ?? screenOutputsProblemOf(WAYUSE_SCREEN_OUTPUTS)
    if (problem) {
        process.stderr.write(`${problem}\n`)
        return closed(listen(createUnavailableApp(problem, process.stderr).fetch))
    }

    const publicKey = WAYUSE_JWT_PUBLIC_KEY ? parsePublicKey(WAYUSE_JWT_PUBLIC_KEY) : undefined
    if (!publicKey) process.stderr.write("config.auth is false: HTTP APIs are open, JWT-protected WebSockets are disabled\n")

    // auth false has no audience, nor does the configuration of an earlier build.
    const auth = {publicKey, audience: (config.auth && config.auth.audience) || DEFAULT_AUDIENCE}
    const tickets = createAuthTickets()
    const app = await createApp({config, stderr: process.stderr, auth, runtimeDir: process.env.XDG_RUNTIME_DIR ?? "", tickets, htdocsDir: options.htdocs})

    // Made before the port opens, so a client that finds /ok answered finds the WebSockets too.
    const upgrade = await createUpgradeHandler({config, auth, tickets, vncPort: defaultVncPort, log: message => process.stderr.write(`${message}\n`)})

    const server = listen(app.fetch)

    server.on("upgrade", upgrade)

    return closed(server)
}
