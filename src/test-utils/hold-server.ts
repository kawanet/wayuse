// A server of /app/chrome/hold for the tests, with stand-ins for sway and Chrome behind it. Chrome has one window at the most.

import assert from "node:assert/strict"
import type {TestContext} from "node:test"
import type {WayuseClient} from "wayuse"
import {WebSocket} from "ws"
import {resolveConfig} from "../build/config.ts"
import {generateKeyPair, signJwt} from "../jwt/jwt-sign.ts"
import {parsePublicKey} from "../jwt/jwt-verify.ts"
import {createAuthTickets} from "../server/auth/auth-ticket.ts"
import {closeOpenedTabs} from "../server/chrome/chrome-close.ts"
import {resolveOpenRequest} from "../server/chrome/chrome-request.ts"
import {showChromeTab} from "../server/chrome/chrome-show.ts"
import type {Exec} from "../server/exec.ts"
import {createServerState} from "../server/state.ts"
import {createUpgradeHandler} from "../server/upgrade.ts"
import {type Answers, TAB_ID, createCDPServer} from "./cdp-server.ts"
import {listen} from "./exec-server.ts"
import {waitFor} from "./fake-chrome.ts"
import {fakeExec} from "./fake-server.ts"

/** A client of /app/chrome/hold on a server of its own, which sends its first message as the connection opens. */
export const connectHold = async (t: TestContext, first: unknown, answers?: Answers) => {
    const chrome = await createHoldServer(t, answers)
    const ws = new WebSocket(`ws://${chrome.origin}/app/chrome/hold`, {headers: {authorization: `Bearer ${chrome.token}`}})
    const received: WayuseClient.ChromeTab[] = []
    ws.on("message", data => received.push(JSON.parse(String(data))))
    const closed = new Promise<string>(resolve => ws.once("close", (code, reason) => resolve(`${code} ${reason}`.trimEnd())))
    ws.once("open", () => ws.send(typeof first === "string" ? first : JSON.stringify(first)))
    // Chrome has let its window go, and so has the server all that it had of it.
    const gone = async () => {
        await waitFor(() => !chrome.opened() && !chrome.sessions() && !chrome.kept())
        assert.deepEqual([chrome.opened(), chrome.sessions(), chrome.kept()], [false, 0, undefined])
        assert.ok(chrome.connections() <= 1)
    }
    return {...chrome, ws, received, closed, gone, started: () => waitFor(() => received.length > 0)}
}

// The devices of the image of the server.
const DEVICES = {
    phone: {width: 393, height: 852, deviceScaleFactor: 2, mobile: true, userAgent: "Mozilla/5.0 (iPhone)", platform: "iPhone"},
    screen: {width: 393, height: 852},
    agent: {userAgent: "Mozilla/5.0 (iPhone)"},
    language: {acceptLanguage: "ja,en"},
}

export const createHoldServer = async (t: TestContext, answers: Answers = {}) => {
    // The window's title and marks, as sway has them.
    let title: string | undefined
    let marks: string[] = []
    const chrome = await createCDPServer(t, {
        "Target.getBrowserContexts": {defaultBrowserContextId: "default"},
        "Browser.getWindowForTarget": {windowId: 1, bounds: {width: 1000, height: 900, windowState: "normal"}},
        "Runtime.evaluate": {result: {value: {visibilityState: "visible", readyState: "complete"}}},
        "Page.getNavigationHistory": {entries: [{}, {}]},
        "Target.createTarget": ({url}) => {
            title = /<title>(.*)<\/title>/.exec(url)![1]
            return {targetId: TAB_ID}
        },
        "Target.getTargets": () => ({targetInfos: title == null ? [] : [{targetId: TAB_ID, type: "page", url: title, title, browserContextId: "default"}]}),
        "Target.closeTarget": () => {
            closeTab()
            return {}
        },
        ...answers,
        // The title is the page's from then on, whatever the test has for the answer.
        "Page.navigate": params => {
            title = params.url
            const answer = answers["Page.navigate"] ?? {}
            return typeof answer === "function" ? answer(params) : answer
        },
    })
    // Another command, or a person, closes the window.
    const closeTab = () => {
        title = undefined
        chrome.closeTab()
    }

    const exec: Exec = async (file, args) => {
        const command = args.at(-1)!
        const mark = /mark --add (\S+),/.exec(command)
        if (mark) marks = [mark[1]!]
        if (command === "get_tree") {
            const nodes = title == null ? [] : [{id: 7, type: "con", name: title, marks, pid: 12, focused: true, rect: {}}]
            return Buffer.from(JSON.stringify({type: "root", nodes: [{type: "output", name: "HEADLESS-1", nodes}]}))
        }
        return mark || command.startsWith("[con_id=7] ") ? Buffer.from(`[{"success": true}]`) : fakeExec(file, args)
    }

    const config = resolveConfig({apps: {chrome: {devices: DEVICES}}}, "wayuse.config.ts")
    const pair = generateKeyPair()
    const lines: string[] = []
    const log = (line: string) => void lines.push(line)
    const state = createServerState(log, chrome.cdpOrigin)
    const {server, origin} = await listen(await createUpgradeHandler({
        auth: {publicKey: parsePublicKey(pair.publicKey), audience: "wayuse"},
        config,
        tickets: createAuthTickets(),
        vncPort: () => 9,
        cdpOrigin: chrome.cdpOrigin,
        runtimeDir: "/run/test",
        exec,
        state,
        log,
    }))
    t.after(() => {
        server.closeAllConnections()
        server.close()
    })

    return {
        ...chrome,
        closeTab,
        origin,
        token: signJwt({aud: "wayuse", sub: "alice"}, pair.privateKey),
        /** The log of the server. */
        lines,
        /** Whether Chrome has its window. */
        opened: () => title != null,
        /** What the server has of the tab, while it is open. */
        kept: () => state.opened.get(TAB_ID),
        tabs: state.opened,
        /** What POST /app/chrome/tab/ does. */
        show: (body: object) => showChromeTab({...state, exec, runtimeDir: "/run/test", log}, resolveOpenRequest(body, config)),
        /** What the server does as it stops. */
        stop: () => closeOpenedTabs({...state, log}),
    }
}
