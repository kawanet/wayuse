# The API

The server in the container answers HTTP requests and WebSockets on one port, `9580` by default.
The [wayuse](../packages/wayuse/README.md) CLI and its JavaScript client call this API. Call it directly from any other language.

The [console](console.md) has a page at `/console/api/` that sends each request and shows the matching `wayuse` command.

## REQUESTS

Send `Authorization: Bearer <JWT>` with each request. `GET /ok` and the files of the console need no token. See [Tokens](tokens.md).
An image built with `auth: false` takes no token. [Without tokens](tokens.md#without-tokens) says which requests it refuses.

A request body and a response are JSON, except for the captures.
An error is answered as `{"error": {"message": "..."}}` with its status.

The paths below start at `/`. Behind a reverse proxy that puts a path ahead of them, add that path.

## THE SERVER

| Request | Response |
|---|---|
| `GET /ok` | An empty 200, for a health check. No token needed. |
| `GET /auth/me` | The claims of the token, as `{"me": {...}}`. |
| `POST /auth/ticket` | A ticket that stands in for the token on one [WebSocket](#websockets): `{"protocols": ["v1.wayuse", "ticket.<UUID>"], "expires_in": 30}`. |
| `GET /wayuse/config` | The [configuration](configuration.md) the image was built from. For `terminal.run`, only names and descriptions are returned. |
| `GET /wayuse/status` | The load and the memory of the host. |
| `POST /ssh/authorized_keys` | Adds one [SSH](terminal.md#ssh) public key, `{"key": "ssh-ed25519 AAAA... comment"}`, in an image built with `terminal.ssh`. |

## SCREENS

A screen is named `HEADLESS-1` and up. `GET /slot/` lists the names.

| Request | Response |
|---|---|
| `GET /slot/` | Screens, windows and VNC client counts in `{"data": [...]}`. |
| `GET /slot/HEADLESS-1` | One screen. |
| `GET /slot/HEADLESS-1/capture.png` | A PNG of the whole screen. |
| `DELETE /slot/HEADLESS-1` | Closes every window on the screen. |
| `POST /slot/HEADLESS-1/click` | Clicks a pixel of the capture, whatever is there: `{"x": 100, "y": 200, "button": "ctrl+button1"}`. |
| `POST /slot/HEADLESS-1/key` | Sends keys to the screen: `{"keys": "ctrl+l .. ctrl+v .. Return"}`. |
| `GET /clipboard` | The text on the clipboard, as `{"text": "..."}`. |
| `PUT /clipboard` | Puts `{"text": "..."}` on the clipboard. |

`button` and `keys` are in the notation of sway's bindsym. A key is the name of an X11 keysym, such as `Return` or `at`, or the character itself.
The modifiers are `shift`, `ctrl`, `mod1` (Alt) and `mod4` (Meta). In `keys`, two to ten dots pause for 100ms each.

A click or a key of `/slot/` reaches whatever is on the screen, Chrome's own address bar included.

## CHROME

An image built with `apps.chrome` also has these. See [Chrome](chrome.md) for the request body and for `wait`.

| Request | Response |
|---|---|
| `GET /app/chrome/tab/` | The state of every tab, as `{"data": [...]}`. |
| `PUT /app/chrome/tab/` | Closes every window on the slot, sets the screen to the size, and opens the URL in a window that fills it. Returns the new tab. |
| `POST /app/chrome/tab/` | Opens the URL in one more window of the size, over what is on the slot. Returns the new tab. |
| `GET /app/chrome/tab/:id` | The state of one tab: its URL and title, its window, and `document.readyState`. |
| `DELETE /app/chrome/tab/:id` | Closes the tab, and returns it as it was. |
| `GET /app/chrome/tab/:id/capture.jpg` | A JPEG of what the tab shows. `Page-Video-Geometry` tells where the page's main video is, as `880x495+16-427`. |
| `GET /app/chrome/tab/:id/capture.html` | The tab's DOM as it is now, as HTML lightened by [html-slim](https://github.com/kawanet/html-slim): no scripts, styles or comments. Structured data (`application/ld+json`) stays. |
| `POST /app/chrome/tab/:id/click` | Clicks a pixel of the capture: `{"x": 100, "y": 200, "button": "ctrl+button1"}`. |
| `POST /app/chrome/tab/:id/evaluate` | Evaluates `{"expression": "document.title"}` in the page, and returns `{"result": {"type": "string", "value": "..."}}`. |

## OPENCODE AND VS CODE

An image built with `apps.opencode` or `apps.vscode` runs the application on a port of its own. The console calls these to sign a browser in.

| Request | Response |
|---|---|
| `POST /app/opencode/pair` | A code that signs one browser in to [opencode](opencode.md), as `{"code": "...", "expires_in": 300}`. Open `/auth/connect/<code>` of opencode with it. |
| `GET /app/vscode/token` | The token that signs a browser in to [VS Code](vscode.md), as `{"token": "..."}`. Open `/?tkn=<token>` of VS Code with it. |

## WEBSOCKETS

| WebSocket | Enabled by | What it carries |
|---|---|---|
| `/wayvnc/HEADLESS-1` | every image | The screen over VNC, for a client such as noVNC. |
| `/exec` | `terminal.exec` | A command with the arguments the client gives, with pipes or a TTY. |
| `/run` | `terminal.run` | A command of the configuration by its name, always with a TTY. |
| `/ssh` | `terminal.ssh` | OpenSSH with public key authentication. |
| `/app/chrome/devtools/browser` | `apps.chrome` | The Chrome DevTools Protocol, for Puppeteer and Playwright. |

All but `/ssh` take `Authorization: Bearer <JWT>` or a one-time ticket. `/ssh` takes no token, as OpenSSH checks the key of its user.
With `auth: false`, only `/ssh` is open.

A browser cannot set a header on a WebSocket. It asks for a ticket with `POST /auth/ticket` and passes the returned `protocols` to the constructor.

```js
new WebSocket("ws://<host>/wayvnc/HEADLESS-1", ["v1.wayuse", "ticket.<UUID>"])
```

The server selects `v1.wayuse`. A ticket expires after one use or 30 seconds.

- [The terminal](terminal.md#protocol) has the messages of `/exec` and `/run`, and [SSH](terminal.md#ssh) has the client side of `/ssh`.
- [Chrome](chrome.md#devtools) has the connection examples of Puppeteer and Playwright.
