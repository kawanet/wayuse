// The way into opencode: makes a link that signs a browser in there, at the address where this browser reaches it.

import {$, BASE, copyField, createConsoleClient, showHost, showTabs} from "./console-client.ts"
import {pairingLinkOf} from "./console-util.ts"

// Kept for each server, as those under one origin have an opencode each.
const URL_KEY = `wayuse:opencode:${BASE}`

const client = createConsoleClient()
const url = (): HTMLInputElement => $<HTMLInputElement>("url")

const show = (message: string, error = false): void => {
    $("message").textContent = message
    $("message").classList.toggle("is-error", error)
}

const pair = async (): Promise<void> => {
    $("result").hidden = true
    const address = url().value.trim()
    if (!pairingLinkOf(address, "")) return show("Enter a URL that starts with http:// or https://", true)

    const {code, expires_in} = await client.pairOpencode()
    const link = pairingLinkOf(address, code)!
    localStorage.setItem(URL_KEY, address)
    $<HTMLTextAreaElement>("link").value = link
    $<HTMLAnchorElement>("open").href = link
    $("result").hidden = false
    show(`Paste this link into opencode, or open it. It works once, within ${Math.round(expires_in / 60)} minutes.`)
}

url().value = localStorage.getItem(URL_KEY) ?? ""

$("form").addEventListener("submit", event => {
    event.preventDefault()
    pair().catch(error => show((error as Error).message, true))
})
$("copy").addEventListener("click", () => void copyField($<HTMLTextAreaElement>("link"), $("copy")))

client.getStatus().then(status => showHost(status.os.hostname, "opencode"), error => console.warn(error))
client.getConfig().then(showTabs, error => show((error as Error).message, true))
