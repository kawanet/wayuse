// The Chrome DevTools Protocol on a WebSocket, for the server and its clients alike. Web standards alone.

/** One connection to Chrome's DevTools Protocol. A caller closes it when done. */
export interface CDP {
    send<T = any>(method: string, params?: object, sessionId?: string): Promise<T>
    /** Listens to an event on this connection. Calling what it returns stops listening. */
    on(method: string, listener: (params: any, sessionId?: string) => void): () => void
    close(): void
}

interface Waiting {
    resolve: (value: any) => void
    reject: (error: Error) => void
    method: string
    sessionId?: string
}

/** Speaks the protocol on a WebSocket that is open. */
export const createCDP = (ws: WebSocket): CDP => {
    let seq = 0
    const waiting = new Map<number, Waiting>()
    const listeners = new Map<string, Set<(params: any, sessionId?: string) => void>>()

    // A call that Chrome will not answer would otherwise never settle.
    const abandon = (reason: string, chosen: (w: Waiting) => boolean = () => true) => waiting.forEach((w, id) => {
        if (!chosen(w)) return
        waiting.delete(id)
        w.reject(new Error(`${w.method}: ${reason}`))
    })

    ws.addEventListener("message", event => {
        const {id, result, error, method, params, sessionId} = JSON.parse(String(event.data))
        if (method) {
            listeners.get(method)?.forEach(listener => listener(params, sessionId))
            if (method === "Target.detachedFromTarget") abandon("CDP session closed", w => w.sessionId === params.sessionId)
            return
        }
        const w = waiting.get(id)
        if (!w) return
        waiting.delete(id)
        if (error) return w.reject(new Error(`${w.method}: ${error.message}`))
        w.resolve(result)
    })

    ws.addEventListener("close", () => abandon("CDP closed"))

    return {
        send: (method, params = {}, sessionId) => new Promise((resolve, reject) => {
            // A closed WebSocket drops what it is given and says nothing.
            if (ws.readyState !== ws.OPEN) return reject(new Error(`${method}: CDP closed`))
            const id = ++seq
            waiting.set(id, {resolve, reject, method, sessionId})
            ws.send(JSON.stringify({id, method, params, sessionId}))
        }),
        on: (method, listener) => {
            const set = listeners.get(method) ?? new Set()
            listeners.set(method, set)
            set.add(listener)
            return () => set.delete(listener)
        },
        close: () => ws.close(),
    }
}
