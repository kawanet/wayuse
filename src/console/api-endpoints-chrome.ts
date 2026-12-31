// The APIs of Chrome that the console's form offers. An application has a file of its own.

import type {Endpoint, Field} from "./api-endpoints.ts"

const OPEN: Field[] = ["url", "slot", "context"]
const WINDOW: Field[] = ["url", "slot", "width", "height", "context"]

export const CHROME_ENDPOINTS: Endpoint[] = [
    {method: "GET", path: "app/chrome/tab/", app: "chrome", cli: ["chrome", "list"], note: "The state of every tab of Chrome."},
    {method: "PUT", path: "app/chrome/tab/", app: "chrome", body: OPEN, cli: ["chrome", "open", ":url", "--slot", ":slot", "--context", ":context"], note: "Shows the URL full screen, and closes every other window on the slot."},
    {method: "POST", path: "app/chrome/tab/", app: "chrome", body: WINDOW, cli: ["chrome", "open", ":url", "--new-window", "--slot", ":slot", "--size", ":size", "--context", ":context"], note: "Opens the URL in a new window, and keeps the others on the slot. With a size, the page of the window has it."},
    {method: "GET", path: "app/chrome/tab/:id", app: "chrome", cli: ["chrome", "show", "--tab", ":id"], note: "The state of one tab."},
    {method: "DELETE", path: "app/chrome/tab/:id", app: "chrome", cli: ["chrome", "close", "--tab", ":id"], note: "Closes the tab, and returns it as it was."},
    {method: "GET", path: "app/chrome/tab/:id/capture.jpg", app: "chrome", shows: "image", query: ["selector"], cli: ["chrome", "capture", "--selector", ":selector", "--tab", ":id", "-o", "capture.jpg"], note: "A JPEG of what the tab shows. A click on the picture is sent as a click at that point. With a selector, it is of that element alone, and takes no click."},
    {method: "GET", path: "app/chrome/tab/:id/capture.html", app: "chrome", shows: "text", query: ["selector"], cli: ["chrome", "html", "--selector", ":selector", "--tab", ":id", "-o", "capture.html"], note: "The tab's DOM as it is now, as HTML without scripts and styles. With a selector, it is of that element alone."},
    {method: "POST", path: "app/chrome/tab/:id/click", app: "chrome", body: ["selector", "x", "y", "button"], cli: ["chrome", "click", ":x", ":y", "--selector", ":selector", "--tab", ":id", "--button", ":button"], note: "Clicks a point of the page, in CSS pixels as getBoundingClientRect() has them. With a selector, it is a point of that element. It reaches the page alone."},
    {method: "POST", path: "app/chrome/tab/:id/evaluate", app: "chrome", body: ["expression"], cli: ["chrome", "eval", ":expression", "--tab", ":id"], note: "Evaluates JavaScript in the tab's page. A promise is awaited, and an exception is a 400."},
    {method: "GET", path: "app/chrome/tab/:id/cookie/", app: "chrome", cli: ["chrome", "cookie", "list", "--tab", ":id"], note: "The cookies of the tab's page, without their values."},
    {method: "GET", path: "app/chrome/tab/:id/cookie/:cookie", app: "chrome", cli: ["chrome", "cookie", "get", ":cookie", "--format", "json", "--tab", ":id"], note: "Every cookie of the name, with its value."},
    {method: "DELETE", path: "app/chrome/tab/:id/cookie/:cookie", app: "chrome", cli: ["chrome", "cookie", "delete", ":cookie", "--tab", ":id"], note: "Deletes every cookie of the name, and returns them."},
    {method: "DELETE", path: "app/chrome/tab/:id/cookie/", app: "chrome", cli: ["chrome", "cookie", "clear", "--tab", ":id"], note: "Deletes every cookie of the tab's page, and returns them."},
    {method: "WS", path: "app/chrome/inspect", app: "chrome", body: ["id", "url-pattern", "header", "query", "req", "res", "max-count", "max-time"], cli: ["chrome", "inspect", "--tab", ":id", "--url", ":url-pattern", "--header", ":header", "--query", ":query", "--req", ":req", "--res", ":res", "--max-count", ":max-count", "--max-time", ":max-time"], note: "The requests of the tab and their responses, as they come. * stands for any characters, and a space separates two patterns."},
]

/** Where a click on a shown picture is sent. The click may take other units than the picture's pixels, and the tab's page then tells how many of them make one. */
export interface Clickable {
    field: "slot" | "id"
    click: string
    pixelRatio?: string
}

/** The capture of a tab, and the endpoint a click on its picture is sent to. */
export const CHROME_CLICKABLE: Record<string, Clickable> = {
    "app/chrome/tab/:id/capture.jpg": {field: "id", click: "POST app/chrome/tab/:id/click", pixelRatio: "devicePixelRatio * visualViewport.scale"},
}
