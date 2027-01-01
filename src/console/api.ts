// The form that tries each API: it shows the request, the wayuse command that does the same, and the response.

import {HTML} from "html-ele"
import {hasChrome} from "../config/features.ts"
import {clearImage, control, fill, image, setStatus, showImage, showResponse, values} from "./api-controls.ts"
import {type Endpoint, type Field, CLICKABLE, INPUTS, SELECTS, cliOf, endpointGroupsOf, endpointOfHash, endpointsFor, fieldsOf, hashOf, keyOf, requestOf} from "./api-endpoints.ts"
import {createRunner} from "./api-run.ts"
import {$, BASE, copyField, createConsoleClient, showHost} from "./console-client.ts"
import {imagePixelOf} from "./console-util.ts"
import {loadMenu} from "./menu.ts"

const client = createConsoleClient()
const runner = createRunner(client)

const STORAGE_KEY = "wayuse:api"

// A click takes a moment to show on the screen, and the capture after it waits that long.
const RECAPTURE_DELAY = 500

// Filled once the server says which applications its image has.
let endpoints: Endpoint[] = []

const chosen = (): Endpoint => endpoints[Number(control("endpoint").value)] ?? endpoints[0]!

const choose = (endpoint: Endpoint | undefined): void => {
    if (endpoint) control("endpoint").value = String(endpoints.indexOf(endpoint))
}

const findByKey = (key: string | undefined): Endpoint | undefined => endpoints.find(endpoint => keyOf(endpoint) === key)

// The choice and the inputs worth keeping are remembered in this browser. Storage that refuses is not an error.
const save = (): void => {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({endpoint: keyOf(chosen()), slot: control("slot").value, url: control("url").value}))
    } catch {
        // works without
    }
}

const restore = (): {endpoint?: string, slot?: string, url?: string} => {
    try {
        return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}")
    } catch {
        return {}
    }
}

// Shows the fields the chosen endpoint takes, and writes out the request and the command they make.
const update = (): void => {
    const endpoint = chosen()
    const used = fieldsOf(endpoint)
    document.querySelectorAll<HTMLElement>("[data-field]").forEach(el => {
        el.hidden = !used.includes(el.dataset.field as Field)
    })

    const request = requestOf(endpoint, values())
    $("method").textContent = endpoint.method
    $("method").dataset.method = endpoint.method
    $("path").textContent = BASE + endpoint.path
    $("note").textContent = endpoint.note
    $("request-label").textContent = endpoint.method === "WS" ? "WebSocket" : "HTTP"
    // The full URL, to copy for another tool or another person: a pull-down's text cannot be selected.
    const url = request.method === "WS" ? client.wsUrlOf(request.path) : `${location.origin}${BASE}${request.path}`
    const lines = [`${request.method} ${url}`]
    if (request.body) lines.push(JSON.stringify(request.body))
    control("request").value = lines.join("\n")
    control("cli").value = cliOf(endpoint, values()) ?? "(no command)"
    save()

    // The address follows the choice, and adds nothing to the history. A browser limits how often it may change, and every key typed comes here.
    const hash = hashOf(endpoint)
    if (location.hash !== hash) history.replaceState(null, "", hash)
}

const loadOptions = async (withChrome: boolean, screens = client.getSlots()): Promise<void> => {
    const [slots, tabs] = await Promise.all([screens, withChrome ? client.getChromeTabs() : []])
    // An empty slot is a choice of its own for opening a window: the server then takes the first.
    fill($<HTMLSelectElement>("slot"), slots.map(slot => [slot.id, slot.id]))
    // A tab outside the default context looks the same on the screen, so the list says which it is.
    const context = (kind: string): string => (kind === "default" ? "" : `[${kind}] `)
    fill($<HTMLSelectElement>("id"), tabs.map(tab => [tab.id, `${tab.sway?.output ?? "-"}  ${tab.name ? `${tab.name} ` : ""}${context(tab.target.context)}${tab.target.title || tab.target.url}`]))
}

let withChrome = false

const run = async ({keepImage = false} = {}): Promise<void> => {
    if (!keepImage) clearImage()
    await runner.run(chosen(), requestOf(chosen(), values()))

    // A request may have opened or closed a tab, and the pull-downs follow.
    await loadOptions(withChrome).catch(error => console.warn(error))
    update()
}

// A click on a shown capture becomes the click request, sent through the form so that the command shown is the one that ran.
const clickImage = async (event: MouseEvent): Promise<void> => {
    const {path = "", target = ""} = image().dataset
    const clickable = CLICKABLE[path]
    if (!clickable || !target || $<HTMLButtonElement>("run").disabled) return

    const {x, y} = imagePixelOf(image(), event.offsetX, event.offsetY)
    let ratio = 1
    try {
        if (clickable.pixelRatio) ratio = Number((await client.evaluateChromeTab(target, clickable.pixelRatio)).value)
    } catch (error) {
        setStatus("ERROR", false)
        return showResponse(String(error))
    }
    choose(findByKey(clickable.click))
    control(clickable.field).value = target
    control("x").value = String(Math.floor(x / ratio))
    control("y").value = String(Math.floor(y / ratio))
    update()
    await run({keepImage: true})

    await new Promise(resolve => setTimeout(resolve, RECAPTURE_DELAY))
    const res = await client.fetch(path.replace(`:${clickable.field}`, encodeURIComponent(target)))
    if (res.ok) showImage(await res.blob(), path, target)
}

const init = async (): Promise<void> => {
    client.getStatus().then(status => showHost(status.os.hostname, "API"), error => console.warn(error))

    const menu = loadMenu(client)
    const config = await menu.config
    withChrome = hasChrome(config)
    endpoints = endpointsFor(config)
    const devices = Object.keys(config.apps.chrome?.devices ?? {})
    fill($<HTMLSelectElement>("device"), [["", "none"], ...devices.map((name): [string, string] => [name, name])])
    // The server refuses a size outside the image's bounds.
    const {screen} = config
    if (screen) {
        control("width").setAttribute("min", String(screen.minWidth))
        control("width").setAttribute("max", String(screen.maxWidth))
        control("height").setAttribute("min", String(screen.minHeight))
        control("height").setAttribute("max", String(screen.maxHeight))
        $("width-hint").textContent = `(${screen.minWidth} to ${screen.maxWidth}, with height)`
        $("height-hint").textContent = `(${screen.minHeight} to ${screen.maxHeight})`
    }

    control("endpoint").append(HTML`${endpointGroupsOf(endpoints, BASE)}`)

    const saved = restore()
    choose(endpointOfHash(endpoints, location.hash) ?? findByKey(saved.endpoint))
    if (saved.url) control("url").value = saved.url

    await loadOptions(withChrome, menu.slots).catch(error => {
        setStatus("ERROR", false)
        $("response").textContent = String(error)
    })
    if (saved.slot && [...$<HTMLSelectElement>("slot").options].some(option => option.value === saved.slot)) control("slot").value = saved.slot
    update()

    for (const id of ["endpoint", ...SELECTS]) control(id).addEventListener("change", update)
    for (const id of INPUTS) control(id).addEventListener("input", update)
    addEventListener("hashchange", () => {
        choose(endpointOfHash(endpoints, location.hash))
        update()
    })
    $("reload").addEventListener("click", () => void loadOptions(withChrome).then(update))
    $("copy").addEventListener("click", () => void copyField($<HTMLTextAreaElement>("cli"), $("copy")))
    $("run").addEventListener("click", () => runner.stop() || void run())
    image().addEventListener("click", event => void clickImage(event))
}

void init()
