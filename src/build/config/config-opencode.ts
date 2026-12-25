// apps.opencode of the configuration, which runs the web UI of opencode on a port of its own.

import type {WayuseBuild} from "@wayuse/build"
import type {WayuseClient} from "wayuse"
import {ConfigError, recordOf} from "./config-check.ts"

export const opencodeOf = (value: unknown, pages: WayuseClient.ConsoleConfig | undefined): WayuseClient.OpencodeConfig => {
    recordOf<WayuseBuild.OpencodeConfig>(value, "config.apps.opencode", [])

    // A browser gets into opencode by a page of the console, which has the token.
    if (!pages) throw new ConfigError("config.console is false, and config.apps.opencode is set. A browser signs in to opencode through the console. Leave one of them out.")

    return {}
}
