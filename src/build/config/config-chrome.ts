// apps.chrome of the configuration, which installs Chrome in the image.

import type {WayuseBuild} from "@wayuse/build"
import type {WayuseClient} from "wayuse"
import {RUNTIME_ENV} from "../dockerfile.ts"
import {CHROME_START_ENV} from "../start-scripts.ts"
import {ConfigError, isRecord, recordOf} from "./config-check.ts"

const CHANNELS = ["stable", "beta", "unstable"] as const

// They keep Chrome to its one profile. Policies given in a configuration replace them.
export const DEFAULT_POLICIES: Record<string, unknown> = {BrowserGuestModeEnabled: false, BrowserAddPersonEnabled: false}

// Each name ends up in Chrome's start script, so it takes only what the shell allows.
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/

// Chrome has these before its start script sets apps.chrome.env. A value given for one would be ignored. Docker and bash set the last six.
const TAKEN_ENV = [...RUNTIME_ENV.map(line => line.split("=")[0]), ...Object.keys(CHROME_START_ENV), "LANG", "PATH", "HOME", "HOSTNAME", "PWD", "SHLVL", "_"]

export const chromeOf = (value: unknown): WayuseClient.ChromeConfig => {
    const chrome = recordOf<WayuseBuild.ChromeConfig>(value, "config.apps.chrome", ["channel", "env", "policies", "userAgent"])

    const channel = chrome.channel ?? "stable"
    if (!CHANNELS.includes(channel as typeof CHANNELS[number])) {
        throw new ConfigError(`config.apps.chrome.channel must be one of ${CHANNELS.join(", ")}: ${JSON.stringify(channel)}`)
    }

    const env: Record<string, string> = {}
    for (const [name, text] of Object.entries(recordOf<Record<string, unknown>>(chrome.env, "config.apps.chrome.env", Object.keys(chrome.env ?? {})))) {
        if (!ENV_NAME.test(name)) throw new ConfigError(`config.apps.chrome.env has an invalid name: ${JSON.stringify(name)}`)
        if (TAKEN_ENV.includes(name)) throw new ConfigError(`config.apps.chrome.env cannot set ${name}, which the container sets itself`)
        if (typeof text !== "string") throw new ConfigError(`config.apps.chrome.env.${name} must be a string`)
        env[name] = text
    }

    // Chrome's own names and values, written to its file as given. Only Chrome can tell a wrong one.
    const policies = chrome.policies ?? DEFAULT_POLICIES
    if (!isRecord(policies)) throw new ConfigError("config.apps.chrome.policies must be an object")

    // Chrome sends it as a header, which a control character would break. An empty one leaves Chrome's own.
    const userAgent = chrome.userAgent ?? ""
    if (typeof userAgent !== "string" || /[\0-\x1f\x7f]/.test(userAgent)) {
        throw new ConfigError(`config.apps.chrome.userAgent must be a string without control characters: ${JSON.stringify(userAgent)}`)
    }

    return {channel: channel as typeof CHANNELS[number], env, policies: {...policies}, ...(userAgent !== "" && {userAgent})}
}
