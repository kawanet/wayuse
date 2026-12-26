// The page that leads into an application on a port of its own: goes on to it signed in, at the address where this browser reaches it.

import type {WayuseClient} from "wayuse"
import {$, BASE, createConsoleClient, showHost} from "./console-client.ts"
import {showMenu} from "./menu.ts"

interface Entry {
    /** The name of the page, in the title and in the key of what the browser keeps. */
    page: string
    /** What signs the browser in. */
    secretOf: (client: WayuseClient.Client) => Promise<string>
    /** Where the browser goes with it. Of an address that is not an http one there is none. */
    linkOf: (address: string, secret: string) => string | undefined
}

export const showEntry = ({page, secretOf, linkOf}: Entry): void => {
    // Kept for each server, as those under one origin have an application each.
    const key = `wayuse:${page}:${BASE}`

    const client = createConsoleClient()
    const url = (): HTMLInputElement => $<HTMLInputElement>("url")

    let asking = false
    let failure = ""

    const update = (): void => {
        const address = url().value.trim()
        const usable = !!linkOf(address, "")
        const message = address && !usable ? "Start the URL with http:// or https://" : failure
        $("message").textContent = message
        $("message").hidden = !message
        $<HTMLButtonElement>("open").disabled = asking || !usable
    }

    // The secret is asked for at the press, so none waits and none expires on the page.
    const open = async (): Promise<void> => {
        const address = url().value.trim()
        if (asking || !linkOf(address, "")) return
        asking = true
        update()
        try {
            const secret = await secretOf(client)
            localStorage.setItem(key, address)
            failure = ""
            // Kept in the history, so Back comes back to this page.
            location.assign(linkOf(address, secret)!)
        } catch (error) {
            failure = (error as Error).message
        } finally {
            asking = false
            update()
        }
    }

    url().value = localStorage.getItem(key) ?? ""
    update()

    url().addEventListener("input", update)
    $("form").addEventListener("submit", event => {
        event.preventDefault()
        void open()
    })

    client.getStatus().then(status => showHost(status.os.hostname, page), error => console.warn(error))
    Promise.all([client.getConfig(), client.getSlots()]).then(([config, slots]) => showMenu(config, slots), error => console.warn(error))
}
