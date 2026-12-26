// A small clipboard window meant to sit beside VNC: read from or send to wayuse, and copy to the local clipboard.

import {ApiError} from "../api/api-client.ts"
import {$, copyField, createConsoleClient, showHost} from "./console-client.ts"
import {showMenu} from "./menu.ts"

const client = createConsoleClient()

const field = (): HTMLTextAreaElement => $<HTMLTextAreaElement>("text")

const setStatus = (text: string, ok?: boolean): void => {
    const el = $("status")
    el.textContent = text
    el.className = `status ${ok == null ? "" : ok ? "ok" : "ng"}`
}

const messageOf = (error: unknown): string => (error instanceof ApiError ? `${error.status} ${error.message}` : String(error))

const charsOf = (text: string): string => `${text.length} ${text.length === 1 ? "char" : "chars"}`

let busy = false
// Incremented on user edits or Clear so in-flight requests never overwrite newer input or status.
let revision = 0

const setBusy = (state: boolean): void => {
    busy = state
    $<HTMLButtonElement>("read").disabled = state
    $<HTMLButtonElement>("send").disabled = state
}

const read = async (): Promise<void> => {
    if (busy) return
    const start = revision
    setBusy(true)
    setStatus("...")
    try {
        const text = await client.getClipboard()
        if (revision !== start) return
        field().value = text
        setStatus(`Read · ${charsOf(text)}`, true)
    } catch (error) {
        if (revision !== start) return
        setStatus(messageOf(error), false)
    } finally {
        setBusy(false)
    }
}

const send = async (): Promise<void> => {
    if (busy) return
    const start = revision
    setBusy(true)
    setStatus("...")
    try {
        const text = await client.setClipboard(field().value)
        if (revision !== start) return
        setStatus(`Sent · ${charsOf(text)}`, true)
    } catch (error) {
        if (revision !== start) return
        setStatus(messageOf(error), false)
    } finally {
        setBusy(false)
    }
}

const init = async (): Promise<void> => {
    Promise.all([client.getConfig(), client.getSlots()]).then(([config, slots]) => showMenu(config, slots), error => console.warn(error))
    client.getStatus().then(status => showHost(status.os.hostname, "clipboard"), error => console.warn(error))

    $("read").addEventListener("click", () => void read())
    $("send").addEventListener("click", () => void send())
    $("clear").addEventListener("click", () => {
        revision++
        field().value = ""
        setStatus("")
        field().focus()
    })
    $("copy").addEventListener("click", () => void copyField(field(), $("copy")))
    // Clear stale sync status and supersede any pending read/send once the user edits the buffer.
    field().addEventListener("input", () => {
        revision++
        setStatus("")
    })

    await read()
}

void init()
