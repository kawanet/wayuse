import assert from "node:assert/strict"
import {readdirSync, readFileSync} from "node:fs"
import {describe, it} from "node:test"
import {resolveConfig} from "../config.ts"
import {ConfigError} from "./config-check.ts"
import {devicesOf} from "./config-device.ts"

const TITLE = "build/config/config-device.test.ts"

const SAMPLES = new URL("../../../packages/build/devices/", import.meta.url)

const UA = "Mozilla/5.0 (Linux; Android 10; K)"
const METADATA = {platform: "Android", platformVersion: "17.0.0", architecture: "", model: "Pixel 9a", mobile: true}

const refusal = (device: unknown, message: string) => assert.throws(() => devicesOf({d: device}), (error: unknown) => error instanceof ConfigError && error.message === `config.apps.chrome.devices.d${message}`, message)

describe(TITLE, () => {
    it("takes a device as it is written", () => {
        assert.equal(devicesOf(undefined), undefined)
        const devices = {
            empty: {},
            sized: {width: 320, height: 320},
            tall: {width: 1280, height: 5461, deviceScaleFactor: 3},
            agent: {acceptLanguage: "ja,en", platform: "iPhone"},
            full: {userAgent: UA, userAgentMetadata: {...METADATA, brands: [{brand: "Not/A)Brand", version: "8"}], formFactors: ["Mobile"], bitness: ""}},
        }
        assert.deepEqual(devicesOf(devices), devices)
    })

    it("takes every sample", () => {
        const names = readdirSync(SAMPLES).filter(file => file.endsWith(".json"))
        assert.deepEqual(names.sort(), ["iphone15pro.json", "mac.json", "pixel9a.json", "windows.json"])
        const devices = Object.fromEntries(names.map(name => [name, JSON.parse(readFileSync(new URL(name, SAMPLES), "utf8"))]))
        assert.deepEqual(resolveConfig({apps: {chrome: {devices}}}, "wayuse.config.ts").apps.chrome?.devices, devices)
    })

    it("bounds a size by the smallest phone and by the pixels of its picture", () => {
        refusal({width: 393}, " takes width and height together")
        refusal({width: 319, height: 852}, ".width must be an integer from 320 to 16384: 319")
        refusal({width: 1280, height: 5462, deviceScaleFactor: 3}, ".height must be an integer from 320 to 5461: 5462")
        refusal({width: 390.5, height: 852}, ".width must be an integer from 320 to 16384: 390.5")
        for (const scale of [0.9, 4.1, "2"]) refusal({deviceScaleFactor: scale}, `.deviceScaleFactor must be a number from 1 to 4: ${JSON.stringify(scale)}`)
    })

    it("refuses what CDP would drop in silence, or only as a window opens", () => {
        refusal("phone", " must be an object")
        refusal({devicePixelRatio: 3}, ".devicePixelRatio is not a known item")
        refusal({mobile: 1}, ".mobile must be true or false")
        refusal({userAgent: ""}, '.userAgent is not valid: ""')
        refusal({userAgent: "a\nb"}, '.userAgent is not valid: "a\\nb"')
        refusal({platform: "ウィンドウズ"}, '.platform is not valid: "ウィンドウズ"')
        refusal({userAgentMetadata: METADATA}, ".userAgentMetadata needs userAgent")
        refusal({userAgent: UA, userAgentMetadata: {...METADATA, model: undefined}}, ".userAgentMetadata.model is not valid: undefined")
        refusal({userAgent: UA, userAgentMetadata: {...METADATA, wow64: false}}, ".userAgentMetadata.wow64 is not a known item")
        refusal({userAgent: UA, userAgentMetadata: {...METADATA, brands: [{brand: "Chromium"}]}}, ".userAgentMetadata.brands[0].version is not valid: undefined")
        refusal({userAgent: UA, userAgentMetadata: {...METADATA, formFactors: "Mobile"}}, ".userAgentMetadata.formFactors must be an array")
    })
})
