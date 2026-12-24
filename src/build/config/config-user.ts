// user of the configuration, which is the user the container runs as.

import type {WayuseBuild} from "@wayuse/build"
import type {WayuseClient} from "wayuse"
import {ConfigError, recordOf, stringOf} from "./config-check.ts"

const DEFAULT_NAME = "wayuse"

// It ends up in a Dockerfile and in the path of the home, so it takes only what useradd does.
const NAME = /^[a-z_][a-z0-9_-]{0,31}$/

// The first uid that is no system user's, in the image as on most hosts.
const DEFAULT_UID = 1000

/**
 * The user of the configuration. host is the uid of the user that builds, which Windows does not have.
 */
export const userOf = (value: unknown, host: number | undefined): WayuseClient.Config["user"] => {
    const user = recordOf<WayuseBuild.UserConfig>(value, "config.user", ["name", "uid", "sudo"])
    const name = stringOf(user.name, "config.user.name", NAME, DEFAULT_NAME)
    const sudo = user.sudo ?? false
    if (typeof sudo !== "boolean") throw new ConfigError("config.user.sudo must be true or false")
    const uid = user.uid ?? Math.max(host ?? 0, DEFAULT_UID)
    if (Number.isSafeInteger(uid) && (uid as number) >= 1) return {name, uid: uid as number, sudo}
    throw new ConfigError(`config.user.uid must be an integer of 1 or more: ${JSON.stringify(uid)}`)
}
