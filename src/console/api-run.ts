// What the Run button of the API form does: it sends a request, and shows what comes back.

import type {WayuseClient} from "wayuse"
import {control, hideResponse, setRunButton, setStatus, showImage, showMessages, showResponse} from "./api-controls.ts"
import {type ApiRequest, type Endpoint, CLICKABLE} from "./api-endpoints.ts"
import {runSocket} from "./api-socket.ts"
import {$} from "./console-client.ts"

export const createRunner = (client: WayuseClient.Client) => {
    const button = $<HTMLButtonElement>("run")

    // Set while a WebSocket is open.
    let opened: AbortController | undefined

    const runMessages = async ({path, body}: ApiRequest, elapsed: () => string): Promise<void> => {
        const {addText, addMessage} = showMessages()
        opened = new AbortController()
        setRunButton("Stop")
        button.disabled = false
        try {
            const {code, reason} = await runSocket({client, path, request: body, onMessage: addMessage, signal: opened.signal})
            if (reason) addText(reason)
            setStatus(`${code} · ${elapsed()}`, code === 1000)
        } finally {
            opened = undefined
            setRunButton("Run")
        }
    }

    const runFetch = async (endpoint: Endpoint, {method, path, body}: ApiRequest, elapsed: () => string): Promise<void> => {
        const init = body ? {method, headers: {"content-type": "application/json"}, body: JSON.stringify(body)} : {method}
        const res = await client.fetch(path, init)
        const mediaType = res.headers.get("content-type")?.split(";")[0]
        setStatus(`${res.status} ${res.statusText} · ${elapsed()}`, res.ok, mediaType)

        if (endpoint.shows === "image" && res.ok) {
            const blob = await res.blob()
            // The picture of an element does not start where the tab does, so a pixel of it is no point to click.
            const field = path.includes("?") ? undefined : CLICKABLE[endpoint.path]?.field
            showImage(blob, endpoint.path, field && control(field).value)
            // The picture is the response, so there is no text until a click on it.
            hideResponse()
        } else {
            showResponse(await res.text())
        }
    }

    return {
        run: async (endpoint: Endpoint, request: ApiRequest): Promise<void> => {
            button.disabled = true
            setStatus("...")
            const started = performance.now()
            const elapsed = () => `${Math.round(performance.now() - started)} ms`
            try {
                if (request.refusal) throw new Error(request.refusal)
                await (request.method === "WS" ? runMessages(request, elapsed) : runFetch(endpoint, request, elapsed))
            } catch (error) {
                setStatus("ERROR", false)
                showResponse(String(error))
            } finally {
                button.disabled = false
            }
        },
        /** Closes the WebSocket, and tells whether there was one. */
        stop: (): boolean => {
            opened?.abort()
            return !!opened
        },
    }
}
