import assert from "node:assert/strict"
import {once} from "node:events"
import {PassThrough, Readable} from "node:stream"
import {describe, it} from "node:test"
import {sendInput} from "./cli-exec-input.ts"

const TITLE = "client/exec/cli-exec-input.test.ts"

const EOF = `{"eof":true}`

// A WebSocket that keeps what is sent, as "<channel>:<text>" for a binary one, and holds it unsent until the test lets it go.
const socketOf = () => {
    const decoder = new TextDecoder()
    const sent: string[] = []
    const ws = {
        readyState: WebSocket.OPEN as number,
        bufferedAmount: 0,
        send(data: string | Uint8Array) {
            if (typeof data === "string") return void sent.push(data)
            sent.push(`${data[0]}:${decoder.decode(data.subarray(1))}`)
            ws.bufferedAmount += data.byteLength
        },
    }
    return {ws, sent}
}

const tick = () => new Promise(resolve => setImmediate(resolve))

const options = {high: 10, low: 4, fail: (error: Error) => assert.fail(error)}

describe(TITLE, () => {
    it("sends the input on channel 0, and then its end", async () => {
        const {ws, sent} = socketOf()
        const input = new PassThrough()
        sendInput(ws, input, options)
        input.write("ab")
        input.end("c")
        await once(input, "end")
        assert.deepEqual(sent, ["0:ab", "0:c", EOF])
    })

    it("sends no more than the end for a terminal, and reads nothing of it", async () => {
        const {ws, sent} = socketOf()
        const input = Object.assign(new PassThrough(), {isTTY: true})
        input.write("typed")
        sendInput(ws, input, options)
        await tick()
        assert.deepEqual(sent, [EOF])
        assert.equal(input.readableLength, 5)
    })

    it("reads a terminal with --tty", async () => {
        const {ws, sent} = socketOf()
        const input = Object.assign(new PassThrough(), {isTTY: true})
        input.write("typed")
        sendInput(ws, input, {...options, terminal: true})
        await tick()
        assert.deepEqual(sent, ["0:typed"])
    })

    it("sends no more than the end without an input, or for one that has ended", async () => {
        const first = socketOf()
        sendInput(first.ws, undefined, options)
        assert.deepEqual(first.sent, [EOF])

        const input = Readable.from([])
        input.resume()
        await once(input, "end")
        const second = socketOf()
        sendInput(second.ws, input, options)
        assert.deepEqual(second.sent, [EOF])
    })

    it("holds the input while the server asks for a pause", async () => {
        const {ws, sent} = socketOf()
        const input = new PassThrough()
        const flow = sendInput(ws, input, options)
        flow.hold(true)
        input.write("ab")
        await tick()
        assert.deepEqual(sent, [])

        flow.hold(false)
        await tick()
        assert.deepEqual(sent, ["0:ab"])
    })

    it("holds the input while the WebSocket holds much unsent, and goes on once it is down to the low mark", async () => {
        const {ws, sent} = socketOf()
        const input = new PassThrough()
        sendInput(ws, input, options)
        input.write("123456789")
        input.write("x")
        input.write("y")
        await tick()
        assert.deepEqual(sent, ["0:123456789", "0:x"])

        ws.bufferedAmount = 5
        await new Promise(resolve => setTimeout(resolve, 50))
        assert.deepEqual(sent, ["0:123456789", "0:x"])

        ws.bufferedAmount = 4
        const until = Date.now() + 1000
        while (sent.length < 3 && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 5))
        assert.deepEqual(sent, ["0:123456789", "0:x", "0:y"])
    })

    it("leaves the input alone once stopped", async () => {
        const {ws, sent} = socketOf()
        const input = new PassThrough()
        sendInput(ws, input, options).stop()
        input.write("ab")
        await tick()
        assert.deepEqual(sent, [])
        assert.equal(input.listenerCount("data"), 0)
        assert.equal(input.listenerCount("error"), 0)
    })

    it("stops reading once the WebSocket is closing", async () => {
        const {ws, sent} = socketOf()
        const input = new PassThrough()
        sendInput(ws, input, options)
        input.write("a")
        await tick()
        ws.readyState = WebSocket.CLOSING
        input.write("b")
        await tick()
        assert.deepEqual(sent, ["0:a"])
        assert.equal(input.isPaused(), true)
        assert.equal(input.listenerCount("data"), 0)
    })

    it("fails for an input that cannot be read", async () => {
        const {ws} = socketOf()
        const input = new PassThrough()
        let failed: Error | undefined
        sendInput(ws, input, {...options, fail: error => (failed = error)})
        input.destroy(new Error("read EISDIR"))
        await tick()
        assert.equal(failed?.message, "read EISDIR")
    })
})
