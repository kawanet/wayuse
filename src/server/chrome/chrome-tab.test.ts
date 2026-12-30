import assert from "node:assert/strict"
import {describe, it, type TestContext} from "node:test"
import {type Answers, createCDPServer, TAB_ID} from "../../test-utils/cdp-server.ts"
import {createServerState} from "../state.ts"
import {type ChromeDeps, findChromeTab, getChromeTabs} from "./chrome-tab.ts"

const TITLE = "server/chrome/chrome-tab.test.ts"

const OTHER = "FEDCBA9876543210FEDCBA9876543210"

describe(TITLE, () => {
    // Chrome with two tabs. A test can close the other one while the server looks into it.
    const setup = async (t: TestContext, answers: (close: () => void) => Answers = () => ({})) => {
        let ids = [TAB_ID, OTHER]
        const chrome = await createCDPServer(t, {
            "Target.getBrowserContexts": {defaultBrowserContextId: "default"},
            "Target.getTargets": () => ({targetInfos: ids.map(targetId => ({targetId, type: "page", browserContextId: "default"}))}),
            "Browser.getWindowForTarget": {windowId: 1, bounds: {width: 1000, height: 900, windowState: "normal"}},
            "Runtime.evaluate": {result: {value: {visibilityState: "visible", readyState: "complete"}}},
            ...answers(() => ids = [TAB_ID]),
        })
        const log = () => undefined
        const deps = {...createServerState(log), cdpOrigin: chrome.cdpOrigin, runtimeDir: "/run/test", exec: async () => Buffer.from(`{"type": "root"}`), log} satisfies ChromeDeps
        const list = async () => (await getChromeTabs(deps)).map(tab => tab.id)
        return {...chrome, deps, list}
    }

    it("asks about the given tab alone", async t => {
        const {deps, sent} = await setup(t)
        assert.equal((await findChromeTab(deps, TAB_ID)).id, TAB_ID)
        assert.equal(sent.filter(line => line.endsWith("Browser.getWindowForTarget")).length, 1)
        await assert.rejects(findChromeTab(deps, "GONE"), /Tab not found: GONE/)
    })

    it("leaves out a tab that closes before its window is known", async t => {
        const {list} = await setup(t, close => ({
            "Browser.getWindowForTarget": ({targetId}) => {
                if (targetId !== OTHER) return {windowId: 1, bounds: {}}
                close()
                return new Error("No target with given id")
            },
        }))
        assert.deepEqual(await list(), [TAB_ID])
    })

    it("leaves out a tab that closes after its window is known", async t => {
        const {list} = await setup(t, close => ({
            "Target.attachToTarget": ({targetId}) => {
                if (targetId !== OTHER) return {sessionId: "page"}
                close()
                return new Error("No target with given id found")
            },
        }))
        assert.deepEqual(await list(), [TAB_ID])
    })

    it("fails as before for an error about a tab that stays", async t => {
        const {list} = await setup(t, () => ({"Browser.getWindowForTarget": new Error("Browser window not found")}))
        await assert.rejects(list(), /Browser window not found/)
    })
})
