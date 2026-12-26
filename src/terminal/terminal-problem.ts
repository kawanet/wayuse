// Only features that rely on tokens must be disabled with auth: false. SSH authenticates its own users.

import type {WayuseClient} from "wayuse"
import {hasExec, hasOpencode, hasRun, hasVscode} from "../config/features.ts"

type Given = Pick<WayuseClient.Config, "auth" | "terminal"> & Partial<Pick<WayuseClient.Config, "apps">>

/**
 * Why the build and server must refuse this configuration, if anything.
 */
export const terminalProblemOf = (config: Given): string | undefined => {
    if (config.auth !== false) return
    const item = hasExec(config) ? "config.terminal.exec" : hasRun(config) ? "config.terminal.run" : hasOpencode(config) ? "config.apps.opencode" : hasVscode(config) && "config.apps.vscode"
    if (item) return `config.auth is false, and ${item} is set. Anyone who reaches the port could run commands. Leave one of them out.`
}
