import type {WayuseClient} from "wayuse"
import serverPkg from "../../packages/server/package.json" with {type: "json"}
import {needsPty} from "../config/features.ts"
import {VERSION} from "./version.ts"

/** The range of a wayuse package for a build of the version: any patch of its minor, so a patch of the build needs no release of the package. */
export const rangeOf = (version: string): string => `^${version.split(".").slice(0, 2).join(".")}`

/** What @wayuse/server needs for an application and leaves out of its own dependencies, as an optional peer. */
export const APP_PACKAGES: Record<keyof WayuseClient.Config["apps"], Record<string, string>> = {
    chrome: {"html-slim": serverPkg.peerDependencies["html-slim"]},
    desktop: {},
    firefox: {},
    opencode: {},
    redir: {},
    vscode: {},
}

/** What @wayuse/server needs for a terminal, as an optional peer too. The server pins it, to a beta of the first version with builds for Linux. */
export const TERMINAL_PACKAGES: Record<string, string> = {"node-pty": serverPkg.peerDependencies["node-pty"]}

/**
 * The package.json of /opt/wayuse: what npm installs into the image. The server and the CLI are in every image, and the rest only where it is needed.
 */
export const npmPackageOf = (config: WayuseClient.Config): string => {
    const dependencies: Record<string, string> = {"@wayuse/server": rangeOf(VERSION)}

    for (const app of Object.keys(config.apps) as (keyof typeof APP_PACKAGES)[]) Object.assign(dependencies, APP_PACKAGES[app])
    if (needsPty(config)) Object.assign(dependencies, TERMINAL_PACKAGES)
    dependencies["wayuse"] = rangeOf(VERSION)

    return JSON.stringify({name: "wayuse-image", private: true, dependencies}, null, 2) + "\n"
}
