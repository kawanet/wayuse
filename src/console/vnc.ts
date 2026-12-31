// One screen over VNC, seen and operated in the browser through noVNC.

import RFB from "@novnc/novnc"
import {hasChrome, hasDesktop} from "../config/features.ts"
import {$, createConsoleClient} from "./console-client.ts"
import {hashParams} from "./console-util.ts"

const client = createConsoleClient()

// The slot is named in the hash: desktop/#!?slot=HEADLESS-1
const SLOT = hashParams(location.hash).get("slot") ?? ""

type State = "connecting" | "connected" | "disconnected"

// The state shows as an emoji in the title, where a browser's tab keeps it in view.
const STATES: Record<State, {icon: string, message?: string, reload?: string}> = {
    connecting: {icon: "⏳", message: "Connecting"},
    connected: {icon: "🖥️"},
    disconnected: {icon: "⚠️", reload: "Disconnected · click to connect again"},
}

// Several hosts have a screen of the same name, so the title carries the host's too.
let hostname = ""
let state: State = "connecting"

const setTitle = (): void => {
    document.title = [STATES[state].icon, hostname, SLOT || "desktop"].filter(Boolean).join(" ")
}

const setState = (name: State, message: string = STATES[name].message ?? ""): void => {
    state = name
    setTitle()
    $("message").textContent = message
    $("message").hidden = !message
    // No button where connecting again would end the same way, as without a slot.
    const reload = !message && STATES[name].reload
    $("reload").textContent = reload || ""
    $("reload").hidden = !reload
}

// A person who opens an empty screen wants something on it. POST adds a window, where PUT would close one opened meanwhile.
// Chrome chooses its size. A size is that of the page, and a page as large as the screen would not fit.
const openIfEmpty = async (): Promise<void> => {
    const slot = await client.getSlot(SLOT)
    if (slot.sway.windows.length) return
    await client.addChromeTab({url: "about:blank", slot: SLOT})
}

const connect = async (): Promise<void> => {
    if (!SLOT) return setState("disconnected", "Name the slot as desktop/#!?slot=HEADLESS-1")
    setState("connecting")

    // A browser cannot set Authorization on a WebSocket, so each connection takes a ticket of its own, and names the screen itself.
    const {protocols} = await client.createAuthTicket()
    const rfb = new RFB($("screen"), client.wsUrlOf(`wayvnc/${encodeURIComponent(SLOT)}`), {wsProtocols: protocols})

    // The picture is scaled to the window, and the screen itself keeps its size.
    rfb.scaleViewport = true
    rfb.resizeSession = false
    rfb.background = "#000"

    rfb.addEventListener("connect", () => {
        setState("connected")
        rfb.focus()
    })
    rfb.addEventListener("disconnect", () => setState("disconnected"))
}

// It does not connect again by itself, so another slot or another try is a reload.
addEventListener("hashchange", () => location.reload())
$("reload").addEventListener("click", () => location.reload())

client.getStatus().then(status => {
    hostname = status.os.hostname
    setTitle()
}, error => console.warn(error))

// The window is opened before the connection starts: wayvnc 0.9.1 may crash when the two overlap.
const start = async (): Promise<void> => {
    if (SLOT) {
        const config = await client.getConfig()
        if (config.auth === false) return setState("disconnected", "VNC is disabled")
        if (!hasDesktop(config) && hasChrome(config)) {
            await openIfEmpty().catch(error => console.warn(error))
        }
    }
    await connect()
}

start().catch(error => {
    console.warn(error)
    setState("disconnected")
})
