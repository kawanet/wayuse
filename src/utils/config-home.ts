import {isAbsolute, join} from "node:path"

// The configuration directory of the user, when the environment tells it. The XDG Base Directory Specification has a relative XDG_CONFIG_HOME ignored.
export const configHomeOf = ({XDG_CONFIG_HOME, HOME}: Record<string, string | undefined>): string | undefined => {
    if (XDG_CONFIG_HOME && isAbsolute(XDG_CONFIG_HOME)) return XDG_CONFIG_HOME
    if (HOME) return join(HOME, ".config")
}
