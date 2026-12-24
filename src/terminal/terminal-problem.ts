// What runs commands in the container, and so may not be in an image without tokens. The build refuses it, and a server given it anyway is out of service.

import type {WayuseClient} from "wayuse"

type Given = Pick<WayuseClient.Config, "auth" | "terminal"> & Partial<Pick<WayuseClient.Config, "apps">>

/**
 * Why the configuration may not have its terminal or its opencode, or nothing where it may.
 */
export const terminalProblemOf = ({auth, terminal, apps}: Given): string | undefined => {
    if (auth !== false) return
    const item = terminal?.exec ? "config.terminal.exec" : terminal?.run ? "config.terminal.run" : apps?.opencode && "config.apps.opencode"
    if (item) return `config.auth is false, and ${item} is set. Anyone who reaches the port could run commands. Leave one of them out.`
}
