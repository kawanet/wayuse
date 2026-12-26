// The controls of the API form. They hold what is entered, and show the status, the response and the picture.

import {EN, HTML} from "html-ele"
import {type Values, CLICKABLE, INPUTS, SELECTS, optionsOf} from "./api-endpoints.ts"
import {$} from "./console-client.ts"

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement

export const control = (id: string): Control => $<Control>(id)

export const values = (): Values => Object.fromEntries([...SELECTS, ...INPUTS].map(field => [field, control(field).value]))

export const setStatus = (text: string, ok?: boolean): void => {
    $("status").textContent = text
    $("status").className = `status ${ok == null ? "" : ok ? "ok" : "ng"}`
}

// Replaces a pull-down's choices, and keeps the one chosen when it is still there.
export const fill = (select: HTMLSelectElement, items: [string, string][]): void => {
    const current = select.value
    select.replaceChildren(HTML`${optionsOf(items)}`)
    if (items.some(([value]) => value === current)) select.value = current
}

export const showResponse = (text: string): void => {
    const response = $("response")
    response.scrollTo(0, 0)
    let json: string
    try {
        json = JSON.stringify(JSON.parse(text), null, 2)
    } catch {
        response.textContent = text || "(no body)"
        return
    }
    // Keep large responses selectable without building a node for every line.
    if (json.length > 100000) {
        response.textContent = json
        return
    }
    const lines = json.split("\n").map(line => {
        const tokens = line.split(/("(?:[^"\\]|\\.)*":?)/g)
        return EN`<span class="line">${tokens.map((part, i) => i % 2 ? EN`<span class="${part.endsWith(":") ? "key" : "string"}">${part}</span>` : EN`${part}`)}</span>`
    })
    response.replaceChildren(HTML`${lines}`)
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
