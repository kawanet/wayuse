# @wayuse/server

[![npm version](https://img.shields.io/npm/v/@wayuse/server)](https://www.npmjs.com/package/@wayuse/server)

Control a Wayland desktop over HTTP and WebSockets. The server hosts the browser console, streams screens over VNC and connects clients to Chrome DevTools and the terminal.

The [Quickstart](https://github.com/kawanet/wayuse/blob/main/docs/quickstart.md) starts the server inside a container on port 9580.

## API

| Request | Response |
|---|---|
| `GET /ok` | An empty 200, for a health check. No token needed. |
| `GET /auth/me` | The claims of the token, as `{"me": {...}}`. |
| `POST /auth/ticket` | Issues a ticket that stands in for the token on one WebSocket: `{"protocols": ["v1.wayuse", "ticket.<UUID>"], "expires_in": 30}`. |
| `GET /wayuse/config` | The resolved configuration. For `terminal.run`, only names and descriptions are returned. |
| `GET /wayuse/status` | The load and the memory of the host. |
| `GET /slot/` | Screens, windows and VNC client counts in `{"data": [...]}`. |
| `GET /slot/HEADLESS-1` | One screen. |
| `GET /slot/HEADLESS-1/capture.png` | A PNG of the whole screen. |
| `DELETE /slot/HEADLESS-1` | Closes every window on the screen. |
| `POST /slot/HEADLESS-1/click` | Clicks a pixel of the capture, whatever is there: `{"x": 100, "y": 200, "button": "ctrl+button1"}`. |
| `POST /slot/HEADLESS-1/key` | Sends keys to the screen: `{"keys": "ctrl+l .. ctrl+v .. Return"}`. |
| `GET /clipboard` | The text on the clipboard, as `{"text": "..."}`. |
| `PUT /clipboard` | Puts `{"text": "..."}` on the clipboard. |
| `POST /ssh/authorized_keys` | Adds one SSH public key, `{"key": "ssh-ed25519 AAAA... comment"}`, in an image built with `terminal.ssh`. |

`button` and `keys` are in the notation of sway's bindsym. A key is the name of an X11 keysym, such as `Return` or `at`, or the character itself.
The modifiers are `shift`, `ctrl`, `mod1` (Alt) and `mod4` (Meta). In `keys`, two to ten dots pause for 100ms each.
The input of `/slot/` goes through wayvnc, so it reaches whatever is on the screen, Chrome's own address bar included.

An image built with `apps.chrome` also has these. A tab's id is the targetId of the Chrome DevTools Protocol.

| Request | Response |
|---|---|
| `GET /app/chrome/tab/` | The state of every tab, as `{"data": [...]}`. |
| `PUT /app/chrome/tab/` | Closes every window on the slot, sets the screen to the size, and opens the URL in a window that fills it. Returns the new tab. |
| `POST /app/chrome/tab/` | Opens the URL in one more window of the size, over what is on the slot. Returns the new tab. |
| `GET /app/chrome/tab/:id` | The state of one tab: its URL and title, its window, and `document.readyState`. `?wait=load` answers after that event of its page. |
| `DELETE /app/chrome/tab/:id` | Closes the tab, and returns it as it was. |
| `GET /app/chrome/tab/:id/capture.jpg` | A JPEG of what the tab shows. `Page-Video-Geometry` tells where the page's main video is, as `880x495+16-427`. |
| `GET /app/chrome/tab/:id/capture.html` | The tab's DOM as it is now, as HTML lightened by [html-slim](https://github.com/kawanet/html-slim): no scripts, styles or comments. Structured data (`application/ld+json`) stays. |
| `POST /app/chrome/tab/:id/click` | Clicks a pixel of the capture: `{"x": 100, "y": 200, "button": "ctrl+button1"}`. |
| `POST /app/chrome/tab/:id/evaluate` | Evaluates `{"expression": "document.title"}` in the page, and returns `{"result": {"type": "string", "value": "..."}}`. |

Use the same request body to open a tab with PUT or POST.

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

Use `wait` to capture a page after it loads or to follow navigation after a click or script.

| Request | Where | The event is of |
|---|---|---|
| `GET /app/chrome/tab/:id`, `capture.jpg`, `capture.html` | `?wait=load` | the current page, including events that already fired. |
| `POST .../click`, `POST .../evaluate` | `"wait": "load"` in the body | the next navigation triggered by the action. |

An image built with `apps.opencode` runs [opencode](https://github.com/kawanet/wayuse/blob/main/docs/opencode.md) on a port of its own, and has this.

| Request | Response |
|---|---|
| `POST /app/opencode/pair` | A code that signs one browser in, as `{"code": "...", "expires_in": 300}`. Open `/auth/connect/<code>` of opencode with it. |

An image built with `apps.vscode` runs [VS Code](https://github.com/kawanet/wayuse/blob/main/docs/vscode.md) on a port of its own, and has this.

| Request | Response |
|---|---|
| `GET /app/vscode/token` | The token that signs a browser in, as `{"token": "..."}`. Open `/?tkn=<token>` of VS Code with it. |

An error is answered as `{"error": {"message": "..."}}` with its status.
The server takes its routes from `/`. A reverse proxy may put a path ahead of them.

## TOKENS

Send `Authorization: Bearer <JWT>` with HTTP requests. `/ok` and static files are public.

Give the container the public key in `WAYUSE_JWT_PUBLIC_KEY`. Keep the private key with the token issuer.
```sh
mkdir -p -m 700 ~/.config/wayuse
npx wayuse jwt keygen -o ~/.config/wayuse/sign.env
npx wayuse --profile sign jwt public-key -o ~/.config/wayuse/server.env
docker run --env-file ~/.config/wayuse/server.env ... my-wayuse
```

See [Tokens](https://github.com/kawanet/wayuse/blob/main/docs/tokens.md) for key generation and signing.

## HTDOCS

Open `/` to reach the [console](https://github.com/kawanet/wayuse/blob/main/docs/console.md) at `/console/`.
The server serves static files from `--htdocs`, which defaults to `/opt/wayuse/htdocs`.

## WEBSOCKET AUTHENTICATION

VNC, exec, run and Chrome DevTools accept either `Authorization: Bearer <JWT>` or a one-time ticket.

## VNC

To control a screen from a browser, pass the `protocols` from `POST /auth/ticket` to the WebSocket constructor.

```js
new WebSocket("ws://<host>/wayvnc/HEADLESS-1", ["v1.wayuse", "ticket.<UUID>"])
```

The server selects `v1.wayuse`. Tickets expire after one use or 30 seconds.
The server relays the WebSocket to the wayvnc of the screen, which listens inside the container alone.

## EXEC AND RUN

| WebSocket | Enabled by | Command |
|---|---|---|
| `/exec` | `terminal.exec` | Client-supplied arguments, with pipes or a TTY |
| `/run` | `terminal.run` | A configured name, always with a TTY |
| `/ssh` | `terminal.ssh` | OpenSSH with public key authentication |

`/exec` and `/run` run as the server's user in its environment and working directory. Only `/exec` accepts a different directory.
The [SSH proxy](https://github.com/kawanet/wayuse/blob/main/docs/terminal.md#ssh) relays binary messages directly to `sshd -i` without a token.
See the [exec and run protocol](https://github.com/kawanet/wayuse/blob/main/docs/terminal.md#protocol) for message formats.

## CHROME DEVTOOLS

An image built with `apps.chrome` relays Chrome's browser DevTools Protocol at `ws://<host>/app/chrome/devtools/browser`.

Connect with Puppeteer using `Authorization: Bearer <JWT>`. Pass `defaultViewport: null` to keep the window size, and call `browser.disconnect()` to leave the shared browser running.

```js
import puppeteer from "puppeteer-core"

const browser = await puppeteer.connect({
    browserWSEndpoint: "wss://wayuse.example.org/app/chrome/devtools/browser",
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

const browser = await chromium.connectOverCDP("wss://wayuse.example.org/app/chrome/devtools/browser", {
    headers: {Authorization: `Bearer ${process.env.WAYUSE_JWT}`},
})
const page = await browser.contexts()[0].newPage()
await page.goto("https://example.com/")
await browser.close()
```

The endpoint stays the same across Chrome restarts. See [Chrome DevTools Protocol](https://github.com/kawanet/wayuse/blob/main/docs/container.md#chrome-devtools-protocol) for connection details.

## LICENSES

This package is under the MIT license, but for what it carries of others:

- The key tables are made from X.Org's keysymdef.h and from keycodemapdb, the latter under its BSD license. Their notices are in [assets/LICENSE.xorgproto](assets/LICENSE.xorgproto) and [assets/LICENSE.keycodemapdb](assets/LICENSE.keycodemapdb).

## COMMAND

```
Usage: wayuse-server [options]
  -p, --port <port>    listen on this port (default: 9580)
  -c, --config <file>  read the generated configuration (default: /opt/wayuse/wayuse.config.json)
  --htdocs <dir>       serve public files from this directory (default: /opt/wayuse/htdocs)
  --env-file <file>    load environment variables from a file (repeatable)
  -v, --version        show the package version
  -h, --help           show this help
Environment:
  WAYUSE_JWT_PUBLIC_KEY  public key for verifying JWTs (required unless auth is false)
  WAYUSE_SCREEN_OUTPUTS  number of screens, 1 to 8 (default: screen.outputs)
```

The access log goes to STDERR, one line per response and without a time.

## SEE ALSO

- https://github.com/kawanet/wayuse
