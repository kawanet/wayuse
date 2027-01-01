import {type CDP, connectCDP} from "./cdp.ts"
import {type SessionSource, type TabSession, createSessionSource} from "./tab-session.ts"

/** The one connection of the server to Chrome, and a session for each tab in use. */
export interface SharedCDP {
    /** Connects at the first use. The connection lasts as long as Chrome does, so the caller does not close it. */
    connect(): Promise<Omit<CDP, "close">>
    /** Takes a share in the session of the tab, which the caller closes. onClose() is called as Chrome goes. */
    attach(targetId: string, onClose?: () => void): Promise<TabSession>
    /** A share for the length of fn. */
    withSession<T>(targetId: string, fn: (tab: TabSession) => Promise<T>): Promise<T>
}

interface Connection {
    cdp: CDP
    sessions: Map<string, SessionSource>
}

export const createSharedCDP = (origin: string): SharedCDP => {
    let current: Promise<Connection> | undefined

    // Chrome has another URL once it is started again, so a connection that has gone is made anew.
    const connection = (): Promise<Connection> => {
        if (current) return current
        const sessions = new Map<string, SessionSource>()
        const forget = () => {
            if (current === made) current = undefined
        }
        const made = connectCDP(origin, () => {
            forget()
            sessions.forEach(session => session.lost())
        }).then(cdp => ({cdp, sessions}))
        made.catch(forget)
        current = made
        return made
    }

    const attach = async (targetId: string, onClose?: () => void): Promise<TabSession> => {
        const {cdp, sessions} = await connection()
        const session = sessions.get(targetId) ?? createSessionSource(cdp, targetId, () => sessions.delete(targetId))
        sessions.set(targetId, session)
        return session.join(onClose)
    }

    return {
        connect: async () => (await connection()).cdp,
        attach,
        withSession: async (targetId, fn) => {
            const tab = await attach(targetId)
            try {
                return await fn(tab)
            } finally {
                tab.close()
            }
        },
    }
}
