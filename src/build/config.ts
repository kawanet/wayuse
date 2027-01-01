import type * as declared from "@wayuse/build"
import type {WayuseBuild} from "@wayuse/build"
import {menuItems} from "../console/menu-items.ts"
import {DEFAULT_AUDIENCE} from "../jwt/jwt-format.ts"
import type {ImageConfig} from "../terminal/image-config.ts"
import {ConfigError, recordOf, stringOf} from "./config/config-check.ts"
import {chromeOf} from "./config/config-chrome.ts"
import {consoleOf} from "./config/config-console.ts"
import {desktopOf} from "./config/config-desktop.ts"
import {firefoxOf} from "./config/config-firefox.ts"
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
    const pages = consoleOf(config.console)
    const screen = screenOf(config.screen)

    const auth = recordOf<WayuseBuild.AuthConfig>(config.auth, "config.auth", ["audience"])

    const given = config.packages ?? []
    if (!Array.isArray(given)) throw new ConfigError("config.packages must be an array")

    // An element without a value names no package. It is left out, where it would reach the Dockerfile as a word.
    const packages: string[] = []
    given.forEach((name, i) => {
        if (name != null) packages.push(stringOf(name, `config.packages[${i}]`, APT_PACKAGE, ""))
    })

    const terminal = terminalOf(config.terminal)
    const base: Omit<Resolved, "apps"> = {
        wayuse: {build: {version: VERSION, config: file}},
        node: nodeOf(config.node),
        timezone: timezoneOf(config.timezone, Intl.DateTimeFormat().resolvedOptions().timeZone),
        user: userOf(config.user, process.getuid?.()),
        ...(screen && {screen}),
        packages,
        auth: {audience: stringOf(auth.audience, "config.auth.audience", AUDIENCE, DEFAULT_AUDIENCE)},
        ...(pages && {console: pages}),
        ...(terminal && {terminal}),
    }

    const apps = recordOf<WayuseBuild.AppsConfig>(config.apps, "config.apps", ["chrome", "desktop", "firefox", "opencode", "redir", "vscode"])
    const installed: Resolved["apps"] = {}
    if (apps.chrome != null) installed.chrome = chromeOf(apps.chrome, base)
    if (apps.desktop != null) installed.desktop = desktopOf(apps.desktop, base)
    if (apps.firefox != null) installed.firefox = firefoxOf(apps.firefox, base)
    if (apps.opencode != null) installed.opencode = opencodeOf(apps.opencode, base)
    if (apps.vscode != null) installed.vscode = vscodeOf(apps.vscode, base)
    // A redir with no port would have nothing to run, so each port can be commented out alone.
    const redir = apps.redir == null ? undefined : redirOf(apps.redir)
    if (redir && Object.keys(redir.ports).length) installed.redir = redir

    const resolved: Resolved = {...base, apps: installed}

    // The menu is all that leads a visitor to a page.
    if (pages && !menuItems(resolved, [], "").length) throw new ConfigError("config.console has no page to show. Set it to false to leave the console out.")
    return resolved
}
