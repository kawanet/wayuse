// The one session the server has with a tab, shared by all who use the tab at the time.

import {HttpError} from "../http-error.ts"
import {type CDP, checkTarget} from "./cdp.ts"

/** What is turned on for a tab, in its workers and its frames of other sites too. */
export interface SessionSetup {
    enable(cdp: CDP, sessionId: string): Promise<unknown>[]
    /** For what should not last as long as the session does. */
    disable?(cdp: CDP, sessionId: string): Promise<unknown>
}

/** A share in the session of a tab. It hears the events of this tab alone, and close() ends the share with its listeners. */
export interface TabSession extends CDP {
    targetId: string
    sessionId: string
    /** Those who give the same setup share it, and it is turned off as the last of them leaves. */
    setUp(setup: SessionSetup): Promise<void>
}

export interface SessionSource {
    /** onClose() is called as the connection to Chrome goes. */
    join(onClose?: () => void): Promise<TabSession>
    /** The connection to Chrome has gone. */
    lost(): void
}

interface ActiveSetup {
    count: number
    ready: Promise<unknown>
}

/** Attaches to the tab, and detaches as the last share ends. onEnd() is called then, or as the tab closes. */
export const createSessionSource = (cdp: CDP, targetId: string, onEnd: () => void): SessionSource => {
    // The session of the page, and those of its workers and its frames of other sites.
    const family = new Set<string>()
    const setups = new Map<SessionSetup, ActiveSetup>()
    const onCloses = new Set<() => void>()
    const offs: (() => void)[] = []
    let shares = 0
    let closed = false

    const enable = (setup: SessionSetup, sessionId: string) => setup.enable(cdp, sessionId)

    // Each new one is held until it is set up, or its first requests would be missed.
    const watchChildren = (sessionId: string) => cdp.send("Target.setAutoAttach", {autoAttach: true, waitForDebuggerOnStart: true, flatten: true}, sessionId)

    const end = () => {
        offs.forEach(off => off())
        onEnd()
    }

    const attached = (async () => {
        await checkTarget(cdp, targetId)
        const {sessionId} = await cdp.send<{sessionId: string}>("Target.attachToTarget", {targetId, flatten: true})
        family.add(sessionId)
        offs.push(
            cdp.on("Target.attachedToTarget", ({sessionId: child}, parent) => {
                if (!parent || !family.has(parent)) return
                family.add(child)
                void Promise.allSettled([...[...setups.keys()].flatMap(setup => enable(setup, child)), watchChildren(child), cdp.send("Runtime.runIfWaitingForDebugger", {}, child)])
            }),
            cdp.on("Target.detachedFromTarget", ({sessionId: gone}) => {
                if (gone !== sessionId) return void family.delete(gone)
                closed = true
                end()
            }),
        )
        return sessionId
    })()

    const setUp = (setup: SessionSetup): Promise<unknown> => {
        const active = setups.get(setup)
        if (active) {
            active.count++
            return active.ready
        }
        const [page, ...children] = [...family].map(sessionId => [...enable(setup, sessionId), watchChildren(sessionId)])
        // A frame may be gone by now, and a worker has less of the protocol.
        const ready = Promise.all([...page!, ...children.map(sent => Promise.allSettled(sent))])
        setups.set(setup, {count: 1, ready})
        return ready
    }

    const tearDown = (setup: SessionSetup): void => {
        if (--setups.get(setup)!.count) return
        setups.delete(setup)
        if (setup.disable) family.forEach(sessionId => void setup.disable!(cdp, sessionId).catch(() => undefined))
    }

    const join = async (onClose?: () => void): Promise<TabSession> => {
        const leaves: (() => void)[] = []
        let left = false
        shares++
        const close = () => {
            if (left) return
            left = true
            leaves.forEach(leave => leave())
            if (--shares || closed) return
            end()
            attached.then(sessionId => cdp.send("Target.detachFromTarget", {sessionId})).catch(() => undefined)
        }

        if (onClose) {
            onCloses.add(onClose)
            leaves.push(() => onCloses.delete(onClose))
        }
        const sessionId = await attached.catch(error => {
            close()
            throw error
        })

        // What has timed out must not go on in a session that others keep.
        const check = (what: string) => {
            if (left) throw new Error(`${what}: CDP closed`)
        }
        const failed = (error: Error): never => {
            throw closed ? new HttpError(404, `Tab closed: ${targetId}`) : error
        }

        return {
            targetId,
            sessionId,
            send: async (method, params, to) => {
                check(method)
                return cdp.send<any>(method, params, to).catch(failed)
            },
            on: (method, listener) => {
                if (left) return () => undefined
                const off = cdp.on(method, (params, from) => {
                    if (from ? family.has(from) : params.sessionId === sessionId) listener(params, from)
                })
                leaves.push(off)
                return off
            },
            setUp: async setup => {
                check("setUp")
                leaves.push(() => tearDown(setup))
                await setUp(setup).catch(failed)
            },
            close,
        }
    }

    return {join, lost: () => onCloses.forEach(onClose => onClose())}
}
