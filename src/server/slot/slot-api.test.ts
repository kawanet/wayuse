import assert from "node:assert/strict"
import {describe, it} from "node:test"
import {createClient} from "../../api/api-client.ts"
import {resolveConfig} from "../../build/config.ts"
import {createFakeServer, fakeExec} from "../../test-utils/fake-server.ts"
import type {Exec} from "../exec.ts"

const TITLE = "server/slot/slot-api.test.ts"

describe(TITLE, () => {
    describe("resize", () => {
        const sent: string[] = []
        const exec: Exec = async (file, args, input) => {
            const command = [file, ...args].join(" ")
            if (!/ mode /.test(command)) return fakeExec(file, args, input)
            sent.push(command)
            return Buffer.from(`[{"success": true}]`)
        }
        const {fetch, jwt} = createFakeServer({exec})
        const client = createClient({url: "http://wayuse.test/", token: jwt, fetch})

        it("gives the screen the size, and answers with the screen", async () => {
            sent.length = 0
            assert.equal((await client.resizeSlot("HEADLESS-2", {width: 1600, height: 1000})).id, "HEADLESS-2")
            assert.deepEqual(sent, ["swaymsg -r output HEADLESS-2 mode 1600x1000"])
        })

        it("sends sway nothing for a size out of bounds, or a screen that is not there", async () => {
            sent.length = 0
            await assert.rejects(client.resizeSlot("HEADLESS-1", {width: 100, height: 1000}), {status: 400, message: "Invalid width: 100 (500 to 1920)"})
            await assert.rejects(client.resizeSlot("HEADLESS-1", {width: 800} as {width: number, height: number}), {status: 400, message: "Specify both width and height"})
            await assert.rejects(client.resizeSlot("HEADLESS-9", {width: 800, height: 600}), {status: 404})
            await assert.rejects(client.resizeSlot("eDP-1", {width: 800, height: 600}), {status: 400, message: "Invalid slot: eDP-1"})
            assert.deepEqual(sent, [])
        })
    })

    describe("in an image without a screen", () => {
        const {fetch, jwt} = createFakeServer({config: resolveConfig({screen: {outputs: 0}}, "wayuse.config.ts")})
        const client = createClient({url: "http://wayuse.test/", token: jwt, fetch})

        it("lists no screen", async () => {
            assert.deepEqual(await client.getSlots(), [])
        })

        it("finds no screen by its name", async () => {
            const refusal = {status: 404, message: "Slot not found: HEADLESS-1"}
            await assert.rejects(client.getSlot("HEADLESS-1"), refusal)
            await assert.rejects(client.captureSlot("HEADLESS-1"), refusal)
            await assert.rejects(client.clearSlot("HEADLESS-1"), refusal)
            await assert.rejects(client.clickSlot("HEADLESS-1", {x: 1, y: 1}), refusal)
            await assert.rejects(client.keySlot("HEADLESS-1", "ctrl+l"), refusal)
            await assert.rejects(client.resizeSlot("HEADLESS-1", {width: 800, height: 600}), refusal)
        })
    })
})
