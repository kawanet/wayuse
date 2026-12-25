import type * as declared from "@wayuse/build"
import type {WayuseBuild} from "@wayuse/build"
import {DEFAULT_AUDIENCE} from "../jwt/jwt-format.ts"
import type {ImageConfig} from "../terminal/image-config.ts"
import {terminalProblemOf} from "../terminal/terminal-problem.ts"
import {ConfigError, recordOf, stringOf} from "./config/config-check.ts"
import {chromeOf} from "./config/config-chrome.ts"
import {consoleOf} from "./config/config-console.ts"
import {nodeOf} from "./config/config-node.ts"
import {opencodeOf} from "./config/config-opencode.ts"
import {redirOf} from "./config/config-redir.ts"
import {screenOf} from "./config/config-screen.ts"
import {terminalOf} from "./config/config-terminal.ts"
import {timezoneOf} from "./config/config-timezone.ts"
import {userOf} from "./config/config-user.ts"
import {vscodeOf} from "./config/config-vscode.ts"
import {VERSION} from "./version.ts"

type Input = WayuseBuild.Config
type Resolved = ImageConfig

// It ends up in a Dockerfile, so it takes only what the name of a package does.
const APT_PACKAGE = /^[a-z0-9][a-z0-9+.-]+$/

// The aud of a token. It reaches no Dockerfile and no script, so any that is not empty will do.
const AUDIENCE = /^[^\0]+$/

export const defineConfig: typeof declared.defineConfig = config => config

/**
 * Fills in every default and refuses what the generated files could not carry.
 * file is the file name of the configuration, given without its directory.
 */
export const resolveConfig = (input: Input, file: string): Resolved => {
    const config = recordOf<Input>(input ?? {}, "config", ["output", "docker", "devcontainer", "node", "apps", "timezone", "user", "screen", "packages", "auth", "console", "terminal"])
    const apps = recordOf<WayuseBuild.AppsConfig>(config.apps, "config.apps", ["chrome", "opencode", "redir", "vscode"])
    const pages = consoleOf(config.console)

    const installed: Resolved["apps"] = {}
    if (apps.chrome != null) installed.chrome = chromeOf(apps.chrome)
    if (apps.opencode != null) installed.opencode = opencodeOf(apps.opencode, pages)
    if (apps.vscode != null) installed.vscode = vscodeOf(apps.vscode, pages)
    // A redir with no port would have nothing to run, so each port can be commented out alone.
    const redir = apps.redir == null ? undefined : redirOf(apps.redir)
    if (redir && Object.keys(redir.ports).length) installed.redir = redir

    // false alone opens the APIs. true checks tokens as a missing item does, and an object says how.
    const auth = config.auth === false ? undefined : recordOf<WayuseBuild.AuthConfig>(config.auth === true ? {} : config.auth, "config.auth", ["audience"])

    const given = config.packages ?? []
    if (!Array.isArray(given)) throw new ConfigError("config.packages must be an array")

    // An element without a value names no package. It is left out, where it would reach the Dockerfile as a word.
    const packages: string[] = []
    given.forEach((name, i) => {
        if (name != null) packages.push(stringOf(name, `config.packages[${i}]`, APT_PACKAGE, ""))
    })

    const terminal = terminalOf(config.terminal)
    const resolved: Resolved = {
        wayuse: {build: {version: VERSION, config: file}},
        node: nodeOf(config.node),
        apps: installed,
        timezone: timezoneOf(config.timezone, Intl.DateTimeFormat().resolvedOptions().timeZone),
        user: userOf(config.user, process.getuid?.()),
        screen: screenOf(config.screen),
        packages,
        // Written out either way, so the server opens its APIs for false alone and never for a missing item.
        auth: auth ? {audience: stringOf(auth.audience, "config.auth.audience", AUDIENCE, DEFAULT_AUDIENCE)} : false,
        ...(pages && {console: pages}),
        ...(terminal && {terminal}),
    }

    const problem = terminalProblemOf(resolved)
    if (problem) throw new ConfigError(problem)
    return resolved
}
