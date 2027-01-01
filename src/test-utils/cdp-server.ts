// A Chrome for the tests with one tab. It answers every command, and a test sends the events.

import {once} from "node:events"
import http from "node:http"
import type net from "node:net"
import type {TestContext} from "node:test"
import {WebSocketServer} from "ws"

export const TAB_ID = "0123456789ABCDEF0123456789ABCDEF"

/** What Chrome answers a command with, by the requestId in it or by its method. */
export type Answers = Record<string, object | Error | ((params: any) => object)>

export const createCDPServer = async (t: TestContext, answers: Answers = {}) => {
    const known: Answers = {
        "Target.getTargets": {targetInfos: [{targetId: TAB_ID, type: "page"}]},
        "Target.attachToTarget": {sessionId: "page"},
        ...answers,
    }
    // The commands Chrome was sent, each after its session.
    const sent: string[] = []
    let attached = 0
    const server = http.createServer((_req, res) => {
        const {port} = server.address() as net.AddressInfo
        res.setHeader("content-type", "application/json").end(JSON.stringify({webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/browser/1`}))
    })
    const wss = new WebSocketServer({server}).on("connection", ws => {
        ws.on("message", async data => {
            const {id, method, sessionId, params} = JSON.parse(String(data))
            sent.push(`${sessionId ?? "-"} ${method}`)
            const answer = known[params.requestId ?? method] ?? {}
            const result = await (typeof answer === "function" ? answer(params) : answer)
            if (method === "Target.attachToTarget" && !(result instanceof Error)) attached++
            if (method === "Target.detachFromTarget") detach()
            // The body of a request comes later than the response to it.
            if (method === "Network.getRequestPostData") await new Promise(resolve => setTimeout(resolve, 20))
            ws.send(JSON.stringify(result instanceof Error ? {id, error: {message: result.message}} : {id, result}))
        })
    })
    await once(server.listen(0, "127.0.0.1"), "listening")
    t.after(() => {
        for (const ws of wss.clients) ws.terminate()
        server.close()
    })

    const send = (message: object) => wss.clients.forEach(ws => ws.send(JSON.stringify(message)))
    const event = (method: string, params: object, sessionId = "page") => send({method, params, sessionId})
    // Chrome tells it to the connection, as the session has ended.
    const detach = () => {
        attached = 0
        send({method: "Target.detachedFromTarget", params: {sessionId: "page"}})
    }
    return {
        cdpOrigin: `http://127.0.0.1:${(server.address() as net.AddressInfo).port}`,
        sent,
        /** The connections Chrome holds. */
        connections: () => wss.clients.size,
        /** The sessions of the tab. */
        sessions: () => attached,
        event,
        closeTab: detach,
        /** Chrome goes away. */
        crash: () => wss.clients.forEach(ws => ws.terminate()),
    }
}
