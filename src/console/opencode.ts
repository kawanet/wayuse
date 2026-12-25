// The way into opencode: goes on to it signed in, at the address where this browser reaches it.

import {$, BASE, createConsoleClient, showHost, showTabs} from "./console-client.ts"
import {pairingLinkOf} from "./console-util.ts"

// Kept for each server, as those under one origin have an opencode each.
const URL_KEY = `wayuse:opencode:${BASE}`

const client = createConsoleClient()
const url = (): HTMLInputElement => $<HTMLInputElement>("url")

let asking = false
let failure = ""

const update = (): void => {
    const address = url().value.trim()
    const usable = !!pairingLinkOf(address, "")
    const message = address && !usable ? "Start the URL with http:// or https://" : failure
    $("message").textContent = message
    $("message").hidden = !message
    $<HTMLButtonElement>("open").disabled = asking || !usable
}

// The code is asked for at the press, so none waits and none expires on the page.
const open = async (): Promise<void> => {
    const address = url().value.trim()
    if (asking || !pairingLinkOf(address, "")) return
    asking = true
    update()
    try {
        const {code} = await client.pairOpencode()
        localStorage.setItem(URL_KEY, address)
        failure = ""
        // Kept in the history, so Back comes back to this page.
        location.assign(pairingLinkOf(address, code)!)
    } catch (error) {
        failure = (error as Error).message
    } finally {
        asking = false
        update()
    }
}

url().value = localStorage.getItem(URL_KEY) ?? ""
update()

url().addEventListener("input", update)
$("form").addEventListener("submit", event => {
    event.preventDefault()
    void open()
})

client.getStatus().then(status => showHost(status.os.hostname, "opencode"), error => console.warn(error))
client.getConfig().then(showTabs, error => console.warn(error))
