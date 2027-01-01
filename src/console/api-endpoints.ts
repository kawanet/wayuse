// The APIs the console's form offers, each with the wayuse command that does the same.

import {type ENode, EN} from "html-ele"
import type {WayuseClient} from "wayuse"
import {isCookieName} from "../api/cookie-name.ts"
import {hasScreen, hasSsh} from "../config/features.ts"
import {type Clickable, CHROME_CLICKABLE, CHROME_ENDPOINTS} from "./api-endpoints-chrome.ts"
import {hashParams} from "./console-util.ts"

/** The form's fields. A path takes them as `:name`, a body as its items, a command as its arguments. */
export type Field = "slot" | "id" | "cookie" | "url" | "replace" | "tab-name" | "device" | "width" | "height" | "context" | "selector" | "x" | "y" | "button" | "keys" | "text" | "key" | "expression"
    | "url-pattern" | "header" | "query" | "req" | "res" | "max-count" | "max-time"

export type Values = Partial<Record<Field, string>>

export const SELECTS: Field[] = ["slot", "id", "replace", "device", "context"]
export const INPUTS: Field[] = ["cookie", "url", "tab-name", "width", "height", "selector", "x", "y", "button", "keys", "text", "key", "expression", "url-pattern", "header", "query", "req", "res", "max-count", "max-time"]

export interface Endpoint {
    /** "WS" is a WebSocket, and its body is the first message. */
    method: "GET" | "PUT" | "POST" | "DELETE" | "WS"
    /** Relative to the server's root, with `:slot` and `:id` where the form's values go. */
    path: string
    /** The fields of the query. One left empty is left out. */
    query?: Field[]
    /** The fields of the JSON body. One left empty is left out, and the server fills in its default. */
    body?: Field[]
    /** What the response is shown as. Default: JSON. */
    shows?: "image" | "text"
    /** The arguments of the wayuse command: a word as it is, `:field` for a value, and an option goes with the value after it. */
    cli?: string[]
    /** The field the command reads on its STDIN, and takes as no argument. */
    stdin?: Field
    /** Offered only by an image that has this application. */
    app?: "chrome" | "opencode" | "vscode"
    note: string
}

const NUMBERS: Field[] = ["width", "height", "x", "y", "max-count", "max-time"]

// Each is true or left out, and its option takes no value.
const FLAGS: Field[] = ["replace"]

// Each takes any number of patterns, separated by spaces.
const LISTS: Field[] = ["url-pattern", "header", "query", "req", "res"]

const patternsOf = (value = ""): string[] => value.split(/\s+/).filter(Boolean)

// The items of a body that are not called as their fields are.
const ITEM_NAMES: Partial<Record<Field, string>> = {id: "tab", "tab-name": "tab", "url-pattern": "url", "max-count": "maxCount", "max-time": "maxTime"}

export const ENDPOINTS: Endpoint[] = [
    {method: "GET", path: "slot/", cli: ["slot", "list"], note: "Every screen."},
    {method: "GET", path: "slot/:slot", cli: ["slot", "show", "--slot", ":slot"], note: "One screen: its sway output, the windows on it, and the number of VNC clients."},
    {method: "DELETE", path: "slot/:slot", cli: ["slot", "clear", "--slot", ":slot"], note: "Closes every window on the screen."},
    {method: "GET", path: "slot/:slot/capture.png", shows: "image", cli: ["slot", "capture", "--slot", ":slot", "-o", "capture.png"], note: "A PNG of the whole screen. A click on the picture is sent as a click at that pixel."},
    {method: "POST", path: "slot/:slot/click", body: ["x", "y", "button"], cli: ["slot", "click", ":x", ":y", "--slot", ":slot", "--button", ":button"], note: "Clicks a pixel of the screen's capture, whatever is there. The button is in the notation of sway's bindsym."},
    {method: "POST", path: "slot/:slot/key", body: ["keys"], cli: ["slot", "key", ":keys", "--slot", ":slot"], note: "Sends keys to the screen, in the notation of sway's bindsym separated by spaces. Two dots pause for 200ms."},
    {method: "POST", path: "slot/:slot/resize", body: ["width", "height"], cli: ["slot", "resize", ":size", "--slot", ":slot"], note: "Changes the size of the screen. The windows on it keep theirs."},
    ...CHROME_ENDPOINTS,
    {method: "POST", path: "app/opencode/pair", app: "opencode", note: "Issues a code that signs one browser in to opencode, at auth/connect/<code> of opencode."},
    {method: "GET", path: "app/vscode/token", app: "vscode", note: "The token that signs a browser in to VS Code, at ?tkn=<token> of VS Code."},
    {method: "GET", path: "clipboard", cli: ["clipboard", "get"], note: "The text on the clipboard, which all screens share."},
    {method: "PUT", path: "clipboard", body: ["text"], cli: ["clipboard", "set"], stdin: "text", note: "Puts the text on the clipboard. Pasting it is a key press: ctrl+v."},
    {method: "POST", path: "ssh/authorized_keys", body: ["key"], note: "Adds one OpenSSH public key to ~/.ssh/authorized_keys."},
    {method: "GET", path: "wayuse/status", cli: ["status"], note: "The load and the memory of the host."},
    {method: "GET", path: "wayuse/config", cli: ["config"], note: "The configuration the image was built from."},
    {method: "GET", path: "auth/me", cli: ["auth", "me"], note: "The claims of the token, as the server reads them."},
    {method: "POST", path: "auth/ticket", cli: ["auth", "ticket"], note: "Issues a ticket that stands in for the token on one WebSocket, such as the one a screen is seen over."},
    {method: "GET", path: "ok", note: "An empty 200, for a health check. It needs no token."},
]

/** What tells one endpoint from another, for the form to remember the choice by. */
export const keyOf = (endpoint: Endpoint): string => `${endpoint.method} ${endpoint.path}`

/** The hash that names an endpoint: "#!?method=POST&endpoint=/app/chrome/tab/". The path has no reverse proxy's prefix, so it is the same on every server. */
export const hashOf = ({method, path}: Endpoint): string => `#!?method=${method}&endpoint=/${path}`

/** The endpoint a hash names. Without a method, it is the first one of the path. */
export const endpointOfHash = (endpoints: Endpoint[], hash: string): Endpoint | undefined => {
    const params = hashParams(hash)
    const method = params.get("method")
    return endpoints.find(endpoint => `/${endpoint.path}` === params.get("endpoint") && (!method || method === endpoint.method))
}

/** The endpoints the server exposes under this image's configuration. */
export const endpointsFor = (config: WayuseClient.Config): Endpoint[] => ENDPOINTS.filter(endpoint => {
    if (endpoint.app && !config.apps[endpoint.app]) return false
    // sway has the screens and the clipboard, so neither is in an image without a screen.
    if (!hasScreen(config) && (endpoint.path.startsWith("slot/") || endpoint.path === "clipboard")) return false
    // Adding an SSH key, issuing a WebSocket ticket and using one are refused when tokens are disabled.
    if (endpoint.path === "ssh/authorized_keys" && (!hasSsh(config) || config.auth === false)) return false
    if ((endpoint.path === "auth/ticket" || endpoint.method === "WS") && config.auth === false) return false
    return true
})

/** The capture a click on the shown picture is sent to, by the path of the capture it came from. */
export const CLICKABLE: Record<string, Clickable> = {
    "slot/:slot/capture.png": {field: "slot", click: "POST slot/:slot/click"},
    ...CHROME_CLICKABLE,
}

/** The choices of a pull-down, each a value and the words shown for it. A tab's title is among the words, so they are escaped. */
export const optionsOf = (items: [string, string][]): ENode[] =>
    items.map(([value, label]) => EN`<option value="${value}">${label}</option>`)

/** The endpoints as the choices of a pull-down, grouped as the server's routes are: by the first part of the path, and by the application under app/. */
export const endpointGroupsOf = (endpoints: Endpoint[], base: string): ENode[] => {
    const groups = new Map<string, ENode[]>()
    endpoints.forEach((endpoint, i) => {
        const [first, second] = endpoint.path.split("/")
        const name = first === "app" ? `app/${second}` : first!
        const options = groups.get(name) ?? []
        groups.set(name, options)
        options.push(EN`<option value="${i}">${endpoint.method.padEnd(6, " ")} ${base}${endpoint.path}</option>`)
    })
    return [...groups].map(([name, options]) => EN`<optgroup label="${name}">${options}</optgroup>`)
}

/** Every field the endpoint takes. */
export const fieldsOf = (endpoint: Endpoint): Field[] => [...(endpoint.path.match(/:\w+/g) ?? []).map(name => name.slice(1) as Field), ...(endpoint.query ?? []), ...(endpoint.body ?? [])]

export interface ApiRequest {
    method: Endpoint["method"]
    /** Relative to the server's root, with the query. */
    path: string
    body?: Record<string, string | number | boolean | string[]>
    /** Why the request is shown and not to be sent. */
    refusal?: string
}

/**
 * The request the form's values make of an endpoint.
 */
export const requestOf = (endpoint: Endpoint, values: Values): ApiRequest => {
    let refusal: string | undefined
    let path = endpoint.path.replace(/:(\w+)/g, (placeholder, field: Field) => {
        const value = values[field] ?? ""
        if (field !== "cookie" || isCookieName(value)) return encodeURIComponent(value)
        // Shown as ":cookie" and not sent. It is a name Chrome takes too, and an empty one would name every cookie.
        refusal = `Invalid cookie name: ${JSON.stringify(value)}`
        return placeholder
    })
    const query = new URLSearchParams(endpoint.query?.flatMap(field => values[field] ? [[field, values[field]]] : []))
    if (query.size) path += `?${query}`
    if (!endpoint.body) return {method: endpoint.method, path, ...(refusal && {refusal})}

    const body: ApiRequest["body"] = {}
    for (const field of endpoint.body) {
        const value = values[field] ?? ""
        const name = ITEM_NAMES[field] ?? field
        if (LISTS.includes(field)) {
            const patterns = patternsOf(value)
            if (patterns.length) body[name] = patterns
        } else if (value !== "") {
            body[name] = FLAGS.includes(field) || (NUMBERS.includes(field) ? Number(value) : value)
        }
    }
    return {method: endpoint.method, path, body}
}

// Quoted for a POSIX shell unless every character is one a shell leaves alone.
const shellWord = (word: string): string => (/^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`)

/**
 * The wayuse command that does what the request does, or undefined for an endpoint without one.
 */
export const cliOf = (endpoint: Endpoint, values: Values): string | undefined => {
    if (!endpoint.cli) return

    const valuesOf = (token: string): string[] => {
        if (token === ":size") return values.width && values.height ? [`${values.width}x${values.height}`] : []
        const field = token.slice(1) as Field
        if (LISTS.includes(field)) return patternsOf(values[field])
        return values[field] ? [values[field]] : []
    }

    const words: string[] = []
    endpoint.cli.forEach((token, i) => {
        const isOption = token.startsWith("--") && endpoint.cli![i + 1]?.startsWith(":")
        if (isOption) return
        if (!token.startsWith(":")) return void words.push(token)
        const option = endpoint.cli![i - 1]
        if (!option?.startsWith("--")) {
            const [value = ""] = valuesOf(token)
            // An empty text is an argument, and an empty number or size is none.
            if (value || (token !== ":size" && !NUMBERS.includes(token.slice(1) as Field))) words.push(shellWord(value))
            return
        }
        // The option comes with each of its values. Without one it is left out, and the command's own default applies.
        for (const value of valuesOf(token)) words.push(option, ...(FLAGS.includes(token.slice(1) as Field) ? [] : [shellWord(value)]))
    })

    const command = ["npx", "wayuse", ...words].join(" ")
    // printf is the shell's own, so the value shows in no list of processes.
    return endpoint.stdin ? `printf %s ${shellWord(values[endpoint.stdin] ?? "")} | ${command}` : command
}
