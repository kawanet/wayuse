/** The part of process that stopOnSignal() uses. */
export interface SignalHost {
    pid: number
    once(signal: NodeJS.Signals, listener: (signal: NodeJS.Signals) => void): unknown
    off(signal: NodeJS.Signals, listener: (signal: NodeJS.Signals) => void): unknown
    kill(pid: number, signal: NodeJS.Signals): unknown
}

/** Runs stop() as the process is asked to end, then ends it by the same signal, msec later at most. Asked again, it ends at once. */
export const stopOnSignal = (stop: () => Promise<unknown>, msec: number, host: SignalHost = process): void => {
    const end = (signal: NodeJS.Signals): void => {
        // With no listener left, either signal ends the process as it would have.
        host.off("SIGTERM", end)
        host.off("SIGINT", end)

        let timer: NodeJS.Timeout
        const late = new Promise(resolve => {
            timer = setTimeout(resolve, msec)
        })
        void Promise.race([stop(), late]).then(() => {
            clearTimeout(timer)
            host.kill(host.pid, signal)
        })
    }
    host.once("SIGTERM", end)
    host.once("SIGINT", end)
}
