# Chrome

An image built with `apps.chrome` has Google Chrome on its screens.

```ts
apps: {
    chrome: {},
},
```

Open pages, read them and click in them from the CLI, the HTTP API or the Chrome DevTools Protocol.
Watch and take over the same window from the [console](console.md).

[The configuration](configuration.md#the-items) has the items of `apps.chrome`: the channel, the environment, the User-Agent and the policies.

## THE COMMANDS

```sh
npx wayuse chrome open https://example.com/ --wait load
npx wayuse chrome eval 'document.title'     # run JavaScript in the page
npx wayuse chrome capture -o page.jpg       # a JPEG of the page alone
```

[wayuse](../packages/wayuse/README.md) lists every command. Each one calls a request of [the API](api.md#chrome).

## OPEN A TAB

`PUT /app/chrome/tab/` and `POST /app/chrome/tab/` take the same request body.

```json
{
  "url": "https://example.com/",
  "slot": "HEADLESS-1",
  "width": 1920,
  "height": 1080,
  "context": "temporary",
  "wait": "load"
}
```

| Item | Default | Meaning |
|---|---|---|
| `url` | required | `http:`, `https:` or `about:`. |
| `slot` | the first screen | The screen the window opens on. |
| `width`, `height` | the size in the image's configuration | Within the bounds in the image's configuration, given together. |
| `context` | `"default"` | `"temporary"` opens the window in a context of its own, which shares no login and no cookie with any other. |
| `wait` | none | Wait for a CDP event such as `DOMContentLoaded`, `load`, `networkAlmostIdle` or `networkIdle`. |

PUT closes every window on the screen first, and sets the screen to the size. POST opens one more window over what is there.

The response is the new tab. Its `id` is the targetId of the Chrome DevTools Protocol, and the other requests take it in their path.

## WAIT

Use `wait` to capture a page after it loads, or to follow the navigation after a click or a script.

| Request | Where | The event is of |
|---|---|---|
| `GET /app/chrome/tab/:id`, `capture.jpg`, `capture.html` | `?wait=load` | the current page, including events that already fired. |
| `POST .../click`, `POST .../evaluate` | `"wait": "load"` in the body | the next navigation triggered by the action. |

## DEVTOOLS

Puppeteer and Playwright connect to Chrome at `ws://<host>/app/chrome/devtools/browser`, on the port of the server.
No other port is published, and the address stays the same when Chrome starts again.

Connect with Puppeteer using `Authorization: Bearer <JWT>`. Pass `defaultViewport: null` to keep the window size, and call `browser.disconnect()` to leave the shared browser running.

```js
import puppeteer from "puppeteer-core"

const browser = await puppeteer.connect({
    browserWSEndpoint: "ws://127.0.0.1:9580/app/chrome/devtools/browser",
    wsOptions: {headers: {Authorization: `Bearer ${process.env.WAYUSE_JWT}`}},
    defaultViewport: null,
})
const page = await browser.newPage()
await page.goto("https://example.com/")
await browser.disconnect()
```

With Playwright:

```js
import {chromium} from "playwright-core"

const browser = await chromium.connectOverCDP("ws://127.0.0.1:9580/app/chrome/devtools/browser", {
    headers: {Authorization: `Bearer ${process.env.WAYUSE_JWT}`},
})
const page = await browser.contexts()[0].newPage()
await page.goto("https://example.com/")
await browser.close()
```

- With `auth: false`, the address answers 404, as the other WebSockets that take a token do.
- The server sends no ping on this WebSocket. Behind a load balancer that closes an idle connection, send a command such as `Browser.getVersion` now and then. Chrome answers it while a command in a page is still running.
