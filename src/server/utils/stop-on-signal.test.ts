import assert from "node:assert/strict"
import {EventEmitter} from "node:events"
import {describe, it} from "node:test"
import {stopOnSignal} from "./stop-on-signal.ts"

const TITLE = "server/utils/stop-on-signal.test.ts"

// A process that only notes the signals it is sent.
const processOf = () => {
    const killed: [number, NodeJS.Signals][] = []
    const kill = (pid: number, signal: NodeJS.Signals) => void killed.push([pid, signal])
    const host = Object.assign(new EventEmitter(), {pid: 123, kill})
    return {host, killed}
}

const tick = () => new Promise(resolve => setImmediate(resolve))

describe(TITLE, () => {
    it("ends by the same signal once it has stopped", async () => {
        for (const signal of ["SIGTERM", "SIGINT"] as const) {
            const {host, killed} = processOf()
            let stopped!: () => void
            stopOnSignal(() => new Promise<void>(resolve => {
                stopped = resolve
            }), 5000, host)

            host.emit(signal, signal)
            await tick()
            assert.deepEqual(killed, [])

            stopped()
            await tick()
            assert.deepEqual(killed, [[123, signal]])
            assert.equal(host.listenerCount(signal), 0)
        }
    })

    it("waits for nothing once asked again, by either signal", () => {
        const {host} = processOf()
        stopOnSignal(() => new Promise(() => {}), 50, host)
        host.emit("SIGTERM", "SIGTERM")
        assert.deepEqual([host.listenerCount("SIGTERM"), host.listenerCount("SIGINT")], [0, 0])
    })

    it("ends after the limit, where the stop takes longer", async () => {
        const {host, killed} = processOf()
        stopOnSignal(() => new Promise(() => {}), 50, host)
        host.emit("SIGTERM", "SIGTERM")

        const until = Date.now() + 5000
        while (!killed.length && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 12))
        assert.deepEqual(killed, [[123, "SIGTERM"]])
    })
})
