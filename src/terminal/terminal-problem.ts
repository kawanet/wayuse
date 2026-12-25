// Only features that rely on tokens must be disabled with auth: false. SSH authenticates its own users.

import type {WayuseClient} from "wayuse"

type Given = Pick<WayuseClient.Config, "auth" | "terminal"> & Partial<Pick<WayuseClient.Config, "apps">>

/**
 * Why the build and server must refuse this configuration, if anything.
 */
export const terminalProblemOf = ({auth, terminal, apps}: Given): string | undefined => {
    if (auth !== false) return
    const item = terminal?.exec ? "config.terminal.exec" : terminal?.run ? "config.terminal.run" : apps?.opencode ? "config.apps.opencode" : apps?.vscode && "config.apps.vscode"
    if (item) return `config.auth is false, and ${item} is set. Anyone who reaches the port could run commands. Leave one of them out.`
}
