import {Hono} from "hono"
import type {ContentfulStatusCode} from "hono/utils/http-status"
import {homedir} from "node:os"
import type {WayuseClient} from "wayuse"
import {type AuthEnv, jwtCheck} from "../jwt/jwt-check-hono.ts"
import type {AuthOptions} from "../jwt/jwt-verify.ts"
import {createAppsApp} from "./apps/apps-api.ts"
import {createAuthApp} from "./auth/auth-api.ts"
import {type AuthTickets, createAuthTickets} from "./auth/auth-ticket.ts"
import {createClipboardApp} from "./clipboard/clipboard-api.ts"
import {DEFAULT_CDP_ORIGIN, DEFAULT_OPENCODE_ORIGIN} from "./defaults.ts"
import type {ServerDeps} from "./deps.ts"
import {type Exec, exec as realExec} from "./exec.ts"
import {HttpError} from "./http-error.ts"
import {type Writer, logger} from "./logger.ts"
import {createSlotApp} from "./slot/slot-api.ts"
import {createStaticApp} from "./static.ts"
import {createSwayLocks} from "./sway/sway-lock.ts"
import {createSshApp} from "./terminal/ssh-api.ts"
import {createWayuseApp} from "./wayuse/wayuse-api.ts"

export interface AppOptions {
    /** The resolved configuration the image was built from. */
    config: WayuseClient.Config
    /** The destination of the access log. */
    stderr: Writer
    /** What a token is verified against. */
    auth: AuthOptions
    /** XDG_RUNTIME_DIR of the sway session. */
    runtimeDir: string
    /** Default: the home of this process's user. */
    homeDir?: string
    /** Runs sway's and wayvnc's commands. Default: the real ones. */
    exec?: Exec
    /** Default: Chrome in the same container. */
    cdpOrigin?: string
    /** Default: opencode in the same container. */
    opencodeOrigin?: string
    /** Default: 5900 + n, where the wayvnc service puts the wayvnc of HEADLESS-n. */
    vncPort?: (n: number) => number
    /** The tickets the WebSocket relay takes. Default: ones no relay shares. */
    tickets?: AuthTickets
    /** Where the image has what a browser loads without a token. Default: where @wayuse/build puts it. */
    htdocsDir?: string
}

const HTDOCS_DIR = "/opt/wayuse/htdocs"

/** Where the wayvnc of HEADLESS-n listens, as the wayvnc service starts it. */
export const defaultVncPort = (n: number): number => 5900 + n

/**
 * The application apart from the socket it listens on, so a test reaches it without one.
 */
export const createApp = async ({config, stderr, auth, runtimeDir, homeDir = homedir(), exec = realExec, cdpOrigin = DEFAULT_CDP_ORIGIN, opencodeOrigin = DEFAULT_OPENCODE_ORIGIN, vncPort = defaultVncPort, tickets = createAuthTickets(), htdocsDir = HTDOCS_DIR}: AppOptions): Promise<Hono<AuthEnv>> => {
    const app = new Hono<AuthEnv>()

    const deps: ServerDeps = {config, exec, runtimeDir, homeDir, cdpOrigin, opencodeOrigin, vncPort, tickets, locks: createSwayLocks(), log: message => stderr.write(`${message}\n`)}

    app.use(logger({stderr}))

    // Open to all: a load balancer's health check carries no token.
    app.get("/ok", c => c.body(null, 200))

    // The console's pages come before the check: a browser sends no token when it loads a page.
    app.route("/", createStaticApp(htdocsDir))
    if (config.console) app.get("/", c => c.redirect("console/"))

    // An application under /x/ checks a login of its own, as its pages know nothing of the token.
    if (config.apps.opencode) app.route("/", (await import("./opencode/opencode-proxy.ts")).createOpencodeProxy(deps))

    // Every route below needs a token, one that does not exist included. Only an image built without the check leaves it out.
    if (config.auth !== false) app.use(jwtCheck(auth, c => c.json({error: {message: "invalid token"}}, 401)))

    app.route("/", createAuthApp(deps))
    app.route("/", createWayuseApp(deps))
    app.route("/", createSlotApp(deps))
    app.route("/", createClipboardApp(deps))
    app.route("/", createSshApp(deps))
    app.route("/", await createAppsApp(deps))

    app.notFound(c => c.json({error: {message: "Not Found"}}, 404))

    app.onError((error, c) => {
        if (error instanceof HttpError) return c.json({error: {message: error.message}}, error.status as ContentfulStatusCode)
        stderr.write(`${error.stack ?? error}\n`)
        return c.json({error: {message: String(error)}}, 500)
    })

    return app
}
