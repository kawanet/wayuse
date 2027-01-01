import {HttpError} from "../http-error.ts"

type Stop = () => Promise<void>

export const stoppingError = (): HttpError => new HttpError(503, "The server is stopping")

/** The windows held now, for the server to close as it stops. */
export interface HoldStops {
    readonly size: number
    /** Refused once the server is stopping, as nothing would close a window opened then. */
    add(stop: Stop): void
    delete(stop: Stop): void
    /** Closes every held window, and takes no more of them. */
    stopAll(): Promise<unknown>
}

export const createHoldStops = (): HoldStops => {
    const stops = new Set<Stop>()
    let stopping = false

    return {
        get size() {
            return stops.size
        },
        add: stop => {
            if (stopping) throw stoppingError()
            stops.add(stop)
        },
        delete: stop => void stops.delete(stop),
        stopAll: () => {
            stopping = true
            return Promise.allSettled([...stops].map(stop => stop()))
        },
    }
}
