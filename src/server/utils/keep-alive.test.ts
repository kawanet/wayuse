import assert from "node:assert/strict"
import {EventEmitter} from "node:events"
import {describe, it} from "node:test"
import type {WebSocket} from "ws"
import {keepAlive} from "./keep-alive.ts"

const TITLE = "server/utils/keep-alive.test.ts"

const MSEC = 50

// A WebSocket that answers each of the first pings with a pong, as the one of ws does by itself, and that closes when it is terminated.
const socketOf = (answers: number) => {
    const ws = new EventEmitter()
    const seen = {pings: 0, terminated: 0}
    const ping = () => {
        if (++seen.pings <= answers) ws.emit("pong")
    }
    const terminate = () => {
        seen.terminated++
        ws.emit("close")
    }
    return {ws: Object.assign(ws, {ping, terminate}), seen}
}

describe(TITLE, () => {
    it("pings at each interval until the WebSocket closes", async () => {
        const {ws, seen} = socketOf(Infinity)
        keepAlive(ws as unknown as WebSocket, MSEC)
        assert.equal(seen.pings, 0)

        const until = Date.now() + 5000
        while (seen.pings < 3 && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 12))
        assert.equal(seen.terminated, 0)
        assert.ok(seen.pings >= 3, `${seen.pings} pings`)

        ws.emit("close")
        const pings = seen.pings
        await new Promise(resolve => setTimeout(resolve, MSEC * 5))
        assert.equal(seen.pings, pings)
    })

    it("terminates a WebSocket that gave no pong for the last ping", async () => {
        const {ws, seen} = socketOf(1)
        keepAlive(ws as unknown as WebSocket, MSEC)

        const until = Date.now() + 5000
        while (!seen.terminated && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 12))
        assert.equal(seen.pings, 2)
        assert.equal(seen.terminated, 1)

        // The close that terminate() brings ends the pings, and the terminate.
        await new Promise(resolve => setTimeout(resolve, MSEC * 5))
        assert.equal(seen.pings, 2)
        assert.equal(seen.terminated, 1)
    })
})
