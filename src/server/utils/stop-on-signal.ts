/** The part of process that stopOnSignal() uses. */
export interface SignalHost {
    pid: number
    once(signal: NodeJS.Signals, listener: (signal: NodeJS.Signals) => void): unknown
    kill(pid: number, signal: NodeJS.Signals): unknown
}

/** Runs stop() as the process is asked to end, then ends it by the same signal, msec later at most. Asked again, it ends at once. */
export const stopOnSignal = (stop: () => Promise<unknown>, msec: number, host: SignalHost = process): void => {
    const end = (signal: NodeJS.Signals): void => {
        const late = new Promise(resolve => setTimeout(resolve, msec))
        // With its listener gone, the signal ends the process as it would have.
        void Promise.race([stop(), late]).then(() => host.kill(host.pid, signal))
    }
    host.once("SIGTERM", end)
    host.once("SIGINT", end)
}
