// A named command in the browser, in a terminal of xterm.js over the whole window.

import {FitAddon} from "@xterm/addon-fit"
import {Terminal} from "@xterm/xterm"
import {$, createConsoleClient} from "./console-client.ts"
import {isFromOrigin} from "./console-util.ts"
import {endLineOf, runInTerminal} from "./terminal-session.ts"

const client = createConsoleClient()

type State = "choosing" | "connecting" | "connected" | "ended"

// The state shows as an emoji in the title, where a browser's tab keeps it in view.
const STATES: Record<State, {icon: string, message?: string}> = {
    choosing: {icon: "💻"},
    connecting: {icon: "⏳", message: "Connecting"},
    connected: {icon: "💻"},
    ended: {icon: "⚠️"},
}

// Several hosts have a terminal, so the title carries the host's name.
let hostname = ""
let state: State = "connecting"

const setTitle = (): void => {
    document.title = [STATES[state].icon, hostname, "terminal"].filter(Boolean).join(" ")
}

// A message tells what goes on. Once the command ends, a button goes back to the menu for another.
const setState = (name: State, {message = STATES[name].message ?? "", reload = ""} = {}): void => {
    state = name
    setTitle()
    $("message").textContent = message
    $("message").hidden = !message
    $("reload").textContent = reload
    $("reload").hidden = !reload
    // The terminal takes no more keys, so its cursor goes still.
    if (name === "ended") {
        term.options.cursorBlink = false
    }
}

// The default colors of xterm.js, on black. A font of the system, as the page loads none of its own.
const term = new Terminal({
    fontFamily: "ui-monospace, Menlo, Consolas, \"DejaVu Sans Mono\", monospace",
    cursorBlink: true,
})
const fit = new FitAddon()
term.loadAddon(fit)
term.open($("terminal"))
fit.fit()

// As the window or the zoom changes, the terminal takes as many cells as fit, and the command is told the new size.
new ResizeObserver(() => fit.fit()).observe($("terminal"))

// A page kept for Back and Forward holds no command. It ends as the page leaves, and starts afresh as the page returns.
const leaving = new AbortController()
window.addEventListener("pagehide", () => leaving.abort())
window.addEventListener("pageshow", event => {
    if (event.persisted) location.reload()
})

client.getStatus().then(status => {
    hostname = status.os.hostname
    setTitle()
}, error => console.warn(error))

const start = async (run: string): Promise<void> => {
    $("choices").hidden = true
    setState("connecting")
    const {protocols} = await client.createAuthTicket()
    const exit = await runInTerminal({
        url: client.wsUrlOf("run"),
        protocols,
        request: {run},
        term,
        signal: leaving.signal,
        onOpen: () => {
            setState("connected")
            term.focus()
        },
    })

    if (exit?.message) term.write(`\r\n${exit.message}\r\n`)
    setState("ended", {reload: endLineOf(exit)})
}

const failed = (error: unknown): void => {
    console.warn(error)
    setState("ended", {reload: endLineOf(undefined)})
}

const choose = async (selected: string | null): Promise<void> => {
    const {terminal} = await client.getConfig()
    const entries = Object.entries(terminal?.run ?? {})
    if (!entries.length) return setState("ended", {message: "No terminal commands configured"})

    const choices = $("choices")
    for (const [name, {description}] of entries) {
        const link = document.createElement("a")
        link.href = `?${new URLSearchParams({run: name})}`
        const label = document.createElement("strong")
        label.textContent = name
        link.append(label)
        if (description) link.append(description)
        choices.append(link)
    }
    setState("choosing")
    choices.hidden = false
    choices.querySelectorAll("a")[Math.max(0, entries.findIndex(([name]) => name === selected))]?.focus()
}

// The menu links here, so only a link of this console starts a command at once.
const run = new URLSearchParams(location.search).get("run")
$("reload").onclick = () => location.replace(location.pathname)
if (run && isFromOrigin(document.referrer, location.origin)) start(run).catch(failed)
else choose(run).catch(failed)
