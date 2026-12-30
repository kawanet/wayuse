// The controls of the API form. They hold what is entered, and show the status, the response and the picture.

import {type ENode, EN, HTML} from "html-ele"
import type {WayuseClient} from "wayuse"
import {bodyFileOf} from "./api-body.ts"
import {type Values, CLICKABLE, INPUTS, SELECTS, optionsOf} from "./api-endpoints.ts"
import {$} from "./console-client.ts"
import {icon} from "./icon.ts"

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement

export const control = (id: string): Control => $<Control>(id)

export const values = (): Values => Object.fromEntries([...SELECTS, ...INPUTS].map(field => [field, control(field).value]))

export const setStatus = (text: string, ok?: boolean, mediaType = ""): void => {
    $("media-type").textContent = mediaType
    $("status").textContent = text
    $("status").className = `status ${ok == null ? "" : ok ? "ok" : "ng"}`
}

/** Turns the Run button into one that stops what it started, and back. */
export const setRunButton = (name: "Run" | "Stop"): void => {
    $("run-label").textContent = name
    $("run").classList.toggle("is-stop", name === "Stop")
    const icon = $("run").querySelector("use")!
    icon.setAttribute("href", icon.getAttribute("href")!.replace(/#.*$/, `#${name.toLowerCase()}`))
}

// Replaces a pull-down's choices, and keeps the one chosen when it is still there.
export const fill = (select: HTMLSelectElement, items: [string, string][]): void => {
    const current = select.value
    select.replaceChildren(HTML`${optionsOf(items)}`)
    if (items.some(([value]) => value === current)) select.value = current
}

// JSON is written out with a number for each line, and any other text as it is.
const fillText = (el: HTMLElement, text: string): void => {
    let json: string
    try {
        json = JSON.stringify(JSON.parse(text), null, 2)
    } catch {
        el.textContent = text || "(no body)"
        return
    }
    // Keep large responses selectable without building a node for every line.
    if (json.length > 100000) {
        el.textContent = json
        return
    }
    const lines = json.split("\n").map(line => {
        const tokens = line.split(/("(?:[^"\\]|\\.)*":?)/g)
        return EN`<span class="line">${tokens.map((part, i) => i % 2 ? EN`<span class="${part.endsWith(":") ? "key" : "string"}">${part}</span>` : EN`${part}`)}</span>`
    })
    el.replaceChildren(HTML`${lines}`)
}

// The links to the bodies. Each keeps its bytes in memory until it is revoked.
let bodyUrls: string[] = []

const clearResponse = (): HTMLElement => {
    for (const url of bodyUrls) URL.revokeObjectURL(url)
    bodyUrls = []
    const response = $("response")
    response.hidden = false
    response.replaceChildren()
    return response
}

export const showResponse = (text: string): void => fillText(clearResponse(), text)

/** Empties the response, and takes it away until there is a text to show. */
export const hideResponse = (): void => {
    clearResponse().hidden = true
}

const bodyLinkOf = (message: WayuseClient.ChromeInspectMessage, bytes: Uint8Array<ArrayBuffer>, requestUrl: string | undefined): ENode => {
    const {type, download} = bodyFileOf(message, bytes, requestUrl)
    const url = URL.createObjectURL(new Blob([bytes], {type}))
    bodyUrls.push(url)
    const label = `${message.contentType?.split(";")[0] || "body"} · ${bytes.length.toLocaleString("en")} bytes`
    const content = EN`${icon("file")}<span>${label}</span>${icon(download ? "download" : "ext")}`
    return download
        ? EN`<a class="body" href="${url}" download="${download}" title="Download" aria-label="Download, ${label}">${content}</a>`
        : EN`<a class="body" href="${url}" target="_blank" rel="noopener" title="Open in new tab" aria-label="Open in new tab, ${label}">${content}</a>`
}

interface Messages {
    /** Adds any text at the end, such as why the server closed the WebSocket. */
    addText(text: string): void
    /** Adds a message of inspect at the end. A body becomes a link under the message that tells of it. */
    addMessage(data: string | Uint8Array<ArrayBuffer>): void
}

/** Empties the response, and returns what adds to it. */
export const showMessages = (): Messages => {
    const response = clearResponse()
    let last: WayuseClient.ChromeInspectMessage
    const urls = new Map<number, string>()

    const addText = (text: string): void => {
        const el = document.createElement("div")
        el.className = "message"
        fillText(el, text)
        response.append(el)
    }

    const addMessage = (data: string | Uint8Array<ArrayBuffer>): void => {
        if (typeof data !== "string") {
            response.lastElementChild!.append(HTML`${bodyLinkOf(last, data, urls.get(last.no))}`)
            return
        }
        last = JSON.parse(data)
        if (last.request) urls.set(last.no, last.request.url)
        addText(data)
    }

    return {addText, addMessage}
}

export const image = (): HTMLImageElement => $<HTMLImageElement>("image")

export const showImage = (blob: Blob, path: string, target: string | undefined): void => {
    if (image().src) URL.revokeObjectURL(image().src)
    image().src = URL.createObjectURL(blob)
    const clickable = !!(CLICKABLE[path] && target)
    image().dataset.path = clickable ? path : ""
    image().dataset.target = clickable ? target : ""
    image().classList.toggle("clickable", clickable)
}

export const clearImage = (): void => {
    if (image().src) URL.revokeObjectURL(image().src)
    image().removeAttribute("src")
    image().dataset.path = ""
    image().dataset.target = ""
    image().classList.remove("clickable")
}
