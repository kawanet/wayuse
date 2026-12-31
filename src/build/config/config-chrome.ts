// apps.chrome of the configuration, which installs Chrome in the image.

import type {WayuseBuild} from "@wayuse/build"
import type {WayuseClient} from "wayuse"
import {CHROME_START_ENV} from "../app-start-scripts.ts"
import {ConfigError, isRecord, recordOf} from "./config-check.ts"
import {devicesOf} from "./config-device.ts"
import {CONTAINER_ENV, envOf} from "./config-env.ts"
import {checkScreen} from "./config-screen.ts"

const CHANNELS = ["stable", "beta", "unstable"] as const

// They keep Chrome to its one profile. Policies given in a configuration replace them.
export const DEFAULT_POLICIES: Record<string, unknown> = {BrowserGuestModeEnabled: false, BrowserAddPersonEnabled: false}

// Chrome has these before its start script sets apps.chrome.env. A value given for one would be ignored.
const TAKEN_ENV = [...CONTAINER_ENV, ...Object.keys(CHROME_START_ENV), "LANG"]

export const chromeOf = (value: unknown, config: Partial<WayuseClient.Config>): WayuseClient.ChromeConfig => {
    const chrome = recordOf<WayuseBuild.ChromeConfig>(value, "config.apps.chrome", ["channel", "devices", "env", "policies", "userAgent"])
    checkScreen("config.apps.chrome", config)

    const channel = chrome.channel ?? "stable"
    if (!CHANNELS.includes(channel as typeof CHANNELS[number])) {
        throw new ConfigError(`config.apps.chrome.channel must be one of ${CHANNELS.join(", ")}: ${JSON.stringify(channel)}`)
    }

    const env = envOf(chrome.env, "config.apps.chrome.env", TAKEN_ENV)

    // Chrome's own names and values, written to its file as given. Only Chrome can tell a wrong one.
    const policies = chrome.policies ?? DEFAULT_POLICIES
    if (!isRecord(policies)) throw new ConfigError("config.apps.chrome.policies must be an object")

    // Chrome sends it as a header, which a control character would break. An empty one leaves Chrome's own.
    const userAgent = chrome.userAgent ?? ""
    if (typeof userAgent !== "string" || /[\0-\x1f\x7f]/.test(userAgent)) {
        throw new ConfigError(`config.apps.chrome.userAgent must be a string without control characters: ${JSON.stringify(userAgent)}`)
    }

    const devices = devicesOf(chrome.devices)

    return {channel: channel as typeof CHANNELS[number], env, policies: {...policies}, ...(userAgent !== "" && {userAgent}), ...(devices && {devices})}
}
