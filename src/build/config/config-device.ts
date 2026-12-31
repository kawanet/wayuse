// The devices of apps.chrome, one of which a held window may be. Their items go to CDP as they are written.

import type {WayuseBuild} from "@wayuse/build"
import {MAX_SIDE, MIN_SIDE} from "../../screen/page-size.ts"
import {ConfigError, isRecord, recordOf} from "./config-check.ts"

const MAX_SCALE = 4

// They go to a site in headers.
const HEADER_TEXT = /^[\x21-\x7e]([\x20-\x7e]*[\x21-\x7e])?$/
const HINT_TEXT = /^[\x20-\x7e]*$/

const textOf = (value: unknown, path: string, pattern: RegExp): void => {
    if (typeof value !== "string" || !pattern.test(value)) throw new ConfigError(`${path} is not valid: ${JSON.stringify(value)}`)
}

const booleanOf = (value: unknown, path: string): void => {
    if (typeof value !== "boolean") throw new ConfigError(`${path} must be true or false`)
}

const listOf = (value: unknown, path: string, check: (item: unknown, path: string) => void): void => {
    if (value == null) return
    if (!Array.isArray(value)) throw new ConfigError(`${path} must be an array`)
    value.forEach((item, index) => check(item, `${path}[${index}]`))
}

const brandOf = (value: unknown, path: string): void => {
    if (!isRecord(value)) throw new ConfigError(`${path} must be an object`)
    const {brand, version} = recordOf<WayuseBuild.UserAgentBrandVersion>(value, path, ["brand", "version"])
    textOf(brand, `${path}.brand`, HINT_TEXT)
    textOf(version, `${path}.version`, HINT_TEXT)
}

// CDP refuses the metadata without these, only as a window opens.
const metadataOf = (value: unknown, path: string): void => {
    if (!isRecord(value)) throw new ConfigError(`${path} must be an object`)
    const metadata = recordOf<WayuseBuild.UserAgentMetadata>(value, path, ["brands", "fullVersionList", "platform", "platformVersion", "architecture", "model", "mobile", "bitness", "formFactors"])
    for (const key of ["platform", "platformVersion", "architecture", "model"] as const) textOf(metadata[key], `${path}.${key}`, HINT_TEXT)
    booleanOf(metadata.mobile, `${path}.mobile`)
    if (metadata.bitness != null) textOf(metadata.bitness, `${path}.bitness`, HINT_TEXT)
    listOf(metadata.brands, `${path}.brands`, brandOf)
    listOf(metadata.fullVersionList, `${path}.fullVersionList`, brandOf)
    listOf(metadata.formFactors, `${path}.formFactors`, (item, at) => textOf(item, at, HINT_TEXT))
}

const integerOf = (value: unknown, path: string, max: number): void => {
    if (!Number.isInteger(value) || (value as number) < MIN_SIDE || (value as number) > max) {
        throw new ConfigError(`${path} must be an integer from ${MIN_SIDE} to ${max}: ${JSON.stringify(value)}`)
    }
}

const deviceOf = (value: unknown, path: string): WayuseBuild.ChromeDeviceConfig => {
    if (!isRecord(value)) throw new ConfigError(`${path} must be an object`)
    const device = recordOf<WayuseBuild.ChromeDeviceConfig>(value, path, ["width", "height", "deviceScaleFactor", "mobile", "userAgent", "acceptLanguage", "platform", "userAgentMetadata"])
    const {width, height, deviceScaleFactor: scale} = device

    if (scale != null && !(typeof scale === "number" && scale >= 1 && scale <= MAX_SCALE)) {
        throw new ConfigError(`${path}.deviceScaleFactor must be a number from 1 to ${MAX_SCALE}: ${JSON.stringify(scale)}`)
    }
    if ((width == null) !== (height == null)) throw new ConfigError(`${path} takes width and height together`)
    if (width != null) {
        const max = Math.floor(MAX_SIDE / (scale as number | undefined ?? 1))
        integerOf(width, `${path}.width`, max)
        integerOf(height, `${path}.height`, max)
    }
    if (device.mobile != null) booleanOf(device.mobile, `${path}.mobile`)
    for (const key of ["userAgent", "acceptLanguage", "platform"] as const) {
        if (device[key] != null) textOf(device[key], `${path}.${key}`, HEADER_TEXT)
    }
    if (device.userAgentMetadata != null) {
        if (device.userAgent == null) throw new ConfigError(`${path}.userAgentMetadata needs userAgent`)
        metadataOf(device.userAgentMetadata, `${path}.userAgentMetadata`)
    }
    return {...device} as WayuseBuild.ChromeDeviceConfig
}

export const devicesOf = (value: unknown): Record<string, WayuseBuild.ChromeDeviceConfig> | undefined => {
    if (value == null) return
    if (!isRecord(value)) throw new ConfigError("config.apps.chrome.devices must be an object")
    return Object.fromEntries(Object.entries(value).map(([name, device]) => [name, deviceOf(device, `config.apps.chrome.devices.${name}`)]))
}
