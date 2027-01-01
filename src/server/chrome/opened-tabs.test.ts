import assert from "node:assert/strict"
import {describe, it} from "node:test"
import {createOpenedTabs} from "./opened-tabs.ts"
import type {SharedCDP} from "./shared-cdp.ts"
import type {TabSession} from "./tab-session.ts"

const TITLE = "server/chrome/opened-tabs.test.ts"

describe(TITLE, () => {
    // A Chrome that closes its tabs only as the test says, or goes away.
    const setup = (refusal?: Error) => {
        const asked: string[] = []
        const closes = new Map<string, () => void>()
        const crashes: (() => void)[] = []
        const left: string[] = []
        const chrome = {
            connect: async () => ({send: async (_method: string, {targetId}: {targetId: string}) => void asked.push(targetId)}),
            attach: async (targetId: string, onClose: () => void) => {
                if (refusal) throw refusal
                crashes.push(onClose)
                const on = (_method: string, listener: (params: object) => void) => void closes.set(targetId, () => listener({sessionId: targetId}))
                return {sessionId: targetId, on, close: () => void left.push(targetId)} as unknown as TabSession
            },
        } as unknown as SharedCDP
        return {opened: createOpenedTabs(chrome), asked, left, close: (id: string) => closes.get(id)!(), crash: () => crashes.forEach(crash => crash())}
    }
    const turn = () => new Promise(resolve => setImmediate(resolve))

    it("knows a tab until it closes", async () => {
        const {opened, close, left} = setup()
        const tab = await opened.add(async () => "A")
        assert.equal(opened.get("A"), tab)
        close("A")
        assert.equal(await tab.closed, undefined)
        assert.deepEqual([opened.get("A"), left], [undefined, ["A"]])
    })

    it("tells of a Chrome that has gone", async () => {
        const {opened, crash} = setup()
        const tab = await opened.add(async () => "A")
        crash()
        assert.equal((await tab.closed)?.message, "Chrome closed the connection")
        assert.equal(opened.get("A"), undefined)
    })

    it("leaves no tab behind that it cannot keep", async () => {
        const {opened, asked} = setup(new Error("refused"))
        await assert.rejects(opened.add(async () => "A"), /^Error: refused$/)
        assert.deepEqual([asked, opened.get("A")], [["A"], undefined])
    })

    it("closes every tab at once, one still to be made among them, and takes no more", async () => {
        const {opened, asked, close} = setup()
        await opened.add(async () => "A")
        await opened.add(async () => "B")
        let make!: (id: string) => void
        void opened.add(() => new Promise(resolve => {
            make = resolve
        }))
        let done = false
        const all = opened.closeAll().then(() => {
            done = true
        })
        await turn()
        assert.deepEqual(asked, ["A", "B"])
        await assert.rejects(opened.add(async () => "D"), /The server is stopping/)

        make("C")
        await turn()
        assert.deepEqual(asked, ["A", "B", "C"])
        for (const id of ["C", "A"]) close(id)
        await turn()
        assert.equal(done, false)
        close("B")
        await all
    })
})
