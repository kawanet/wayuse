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
npx wayuse chrome open https://example.com/ --detach --replace --wait load
npx wayuse chrome eval 'document.title'     # run JavaScript in the page
npx wayuse chrome capture -o page.jpg       # a JPEG of the page alone
npx wayuse chrome cookie list               # the cookies of the page
npx wayuse chrome inspect                   # the requests of the page for 10 seconds
```

[wayuse](../packages/wayuse/README.md) lists every command. `inspect` and `open` without `--detach` use [WebSockets](api.md#websockets). The others use [the HTTP API](api.md#chrome).

## OPEN A TAB

```sh
npx wayuse chrome open https://example.com/                     # until Ctrl-C
npx wayuse chrome open https://example.com/ --max-time 60000    # for a minute
npx wayuse chrome open https://example.com/ --detach            # until the tab is closed
npx wayuse chrome open https://example.com/ --detach --replace  # in place of every other window
```

`open` opens a window, prints its tab and keeps running. The tab closes as the command ends, so none stays behind. The command also ends as the tab closes.
With `--detach`, the command ends after the open and the tab stays. Use it ahead of other commands in a script.

A program has the same two ways in the API. Both take the same JSON and answer with the tab.

| Request | The tab stays open |
|---|---|
| WebSocket `/app/chrome/hold`, with the JSON as its first message | until the WebSocket closes |
| `POST /app/chrome/tab/`, with the JSON as its body | until it is closed |

```json
{"url": "https://example.com/", "tab": "@phone-1", "device": "iphone15pro", "wait": "load"}
```

| Option | Item | Default | Meaning |
|---|---|---|---|
| | `url` | required | `http:`, `https:` or `about:`. |
| `--replace` | `replace` | `false` | `true` closes every other window on the screen first. Without a size, the window then fills the screen. |
| `--tab` | `tab` | none | [A name](#name-a-tab) for the tab, such as `@phone-1`. |
| `--device` | `device` | none | [A device](#open-as-a-device) of `apps.chrome.devices`. |
| `--size` | `width`, `height` | the device's, if it has one | The size of the page. Give both, within the bounds in the image's configuration. Without them, the window fills an empty screen, and Chrome chooses on one with windows. |
| `--slot` | `slot` | the first screen | The screen the window opens on. |
| `--context` | `context` | `"default"` | `"temporary"` opens the window in a context of its own, which shares no login and no cookie with any other. |
| `--wait` | `wait` | none | Wait for a CDP event such as `DOMContentLoaded`, `load`, `networkAlmostIdle` or `networkIdle`, or for a number of milliseconds up to 60000. With [a list](#wait), the first to come ends the wait. |
| `--max-time` | `maxTime` | none | Closes the tab after these milliseconds. It is for the WebSocket, so not with `--detach`. |

- The server closes every tab it has opened as it is asked to stop. A tab opened by hand or by a page stays.
- With `auth: false`, the WebSocket is unavailable. Use `--detach`.

The screen keeps its size. To show a page on a screen of another size, resize the screen first:

```sh
npx wayuse slot resize 1920x1080
npx wayuse chrome open https://example.com/ --detach --replace
```

The tabs and the address bar of a new window come on top of its page. With a page as large as the screen, the window is taller than the screen. Chrome makes no window narrower than 500 pixels.

The `id` of the tab is the targetId of the Chrome DevTools Protocol, and the other requests take it in their path. Its `openedAt` is the time it was opened. A tab opened by hand or by a page has none.

## NAME A TAB

```sh
npx wayuse chrome open https://example.com/ --detach --tab @docs --wait load
npx wayuse chrome capture --tab @docs -o first.jpg
npx wayuse chrome open https://example.com/next --detach --tab @docs --wait load
npx wayuse chrome capture --tab @docs -o second.jpg
```

A name is `@` and letters, digits or any of `. _ - : +`. Every command with `--tab` takes it in place of the id, until the tab closes. `chrome list` shows the names in use.

`open` uses the tab that has the name already, and opens a window only if there is none.

- `--device` and `--size` change the open tab too. It keeps what you leave out.
- `--replace` closes the other windows. It fills the screen with the window of the tab, unless you give the size again.
- The tab stays on its screen and in its context. Another `--slot` or `--context` is an error.
- A page that asks whether to leave it is left. So is one that has crashed or does not answer.
- The tab closes as any `open` without `--detach` that uses it ends. Put a time or a UUID in the name for a tab of your own.

## OPEN AS A DEVICE

A site may send another page to a phone. Give the configuration a [device](#devices):

```ts
import {defineConfig} from "@wayuse/build"
import iphone15pro from "@wayuse/build/devices/iphone15pro.json" with {type: "json"}

export default defineConfig({
    apps: {
        chrome: {devices: {iphone15pro}},
    },
})
```

Then open a window as that device:

```sh
npx wayuse chrome open https://example.com/ --detach --tab @phone-1 --device iphone15pro --wait load
npx wayuse chrome capture --tab @phone-1 -o page.jpg
npx wayuse chrome close --tab @phone-1
```

- `wayuse config` lists the devices.
- The tab is the device until it closes, on every page that it goes to. A tab that the page opens has Chrome's own.
- With `--size`, the window has that size and the device keeps its own layout.
- No side of a capture may exceed 16384 pixels.

## DEVICES

`apps.chrome.devices` gives each device a name. Every item may be left out, and then it is Chrome's own.

| Item | Meaning |
|---|---|
| `width`, `height` | The size of the page in CSS pixels, from 320. Give both. |
| `deviceScaleFactor` | The `devicePixelRatio`, from 1 to 4. A capture of 393x852 at 3 has 1179x2556 pixels. |
| `mobile` | `true` lays the page out as on a phone. |
| `userAgent` | The User-Agent. |
| `acceptLanguage` | The `Accept-Language` header and `navigator.languages`, as `ja,en-US`. Chrome adds the `q` weights. |
| `platform` | `navigator.platform`. |
| `userAgentMetadata` | The client hints, as `Sec-CH-UA-Platform` and `navigator.userAgentData` have them. It needs `userAgent`. |

- The items have the names of `Emulation.setDeviceMetricsOverride` and `Emulation.setUserAgentOverride` of the Chrome DevTools Protocol.
- With `userAgent` and no `userAgentMetadata`, Chrome sends no client hints, as Safari does.
- Chrome puts `navigator.platform` back to its own as a client of `/app/chrome/devtools/browser` leaves the tab. The next page load has the device's again.
- `@wayuse/build/devices/` has `windows`, `mac`, `iphone15pro` and `pixel9a`. They are samples taken from real devices, so their versions grow old.
- The devices are baked into the image. Build it again after a change.

## CAPTURE A LONG PAGE

`capture.jpg` takes what the tab shows. Give a height to capture the page below it too:

```sh
npx wayuse chrome capture --height 960-4000 -o page.jpg
```

`GET /app/chrome/tab/:id/capture.jpg?height=960-4000` is the same request.

`960-4000` takes the rest of the page, but at least 960 and at most 4000 CSS pixels. Either end may be left out, as in `960-`. One number, such as `960`, is the height itself.

Many pages load an image only when it comes near the screen. Scroll through such a page first:

```sh
npx wayuse chrome eval - <<'END'
(async () => {
    for (let top = 0; top < document.documentElement.scrollHeight; top += innerHeight) {
        scrollTo({top, behavior: "instant"})
        await new Promise(resolve => setTimeout(resolve, 100))
    }
    scrollTo({top: 0, behavior: "instant"})
})()
END
npx wayuse chrome capture --height 960-4000 --wait 1000 -o page.jpg
```

- The picture starts from where the page is scrolled to.
- A height that fits the screen does not scroll or resize the page. A taller one may move what a phone shows, so capture again before a `click`.
- An element fixed to the screen, such as a cookie banner, covers a part of the picture. Close it first.
- Some pages scroll inside an element of their own, and have nothing below the screen. [Open it as a tall device](#open-as-a-device). The same goes for another width.

## CAPTURE AN ELEMENT

`capture` and `html` take a CSS selector for a part of the page:

```sh
npx wayuse chrome capture --selector 'video#player' -o player.jpg
npx wayuse chrome html --selector main -o main.html
```

`GET /app/chrome/tab/:id/capture.jpg?selector=video%23player` and `capture.html?selector=main` are the same requests. A `#` in a URL is written as `%23`.

- The first element that matches is taken. When nothing matches, it is an error.
- `capture` takes an element above or below the screen too, and leaves the page where it is scrolled to.
- What covers the element is in the picture too. An element without a size, as by `display: none`, is an error.
- `--selector` goes without `--height`. A side of more than 16384 pixels is cut there.

## CLICK

`click` takes a point in CSS pixels, from the top left of what the tab shows, or the selector of an element:

```sh
npx wayuse chrome click 100 200
npx wayuse chrome click --selector '#button'
```

- With a selector, the point is the center of the part of the element that is on the screen.
- The numbers of `getBoundingClientRect()` are such a point as they are. A selector is another way to give the point: what covers the element gets the click. An element that has no place, as by `display: none`, is an error.
- For most buttons and links, `chrome eval 'document.querySelector("a").click()'` is enough. `click` moves and presses the mouse, so it also reaches a `mousedown` handler, a `<canvas>` and a frame of another site.
- To click what you see in `capture.jpg`, divide its pixels by `devicePixelRatio`: by 2 in a device with a `deviceScaleFactor` of 2. When a phone shows the page smaller or larger than it is, divide them by `visualViewport.scale` too.
- A point outside of `innerWidth` and `innerHeight` is an error, and so is an element with no part on the screen. Scroll to it first: `chrome eval 'document.querySelector("#button").scrollIntoView({block: "center", behavior: "instant"})'`. The two sizes may be larger than what a phone shows. A point beyond that still gets the click, and an element does not.
- The wheel may move what a phone shows apart from the page, on a page wider or larger than the phone. Subtract `visualViewport.offsetLeft` and `visualViewport.offsetTop` from a point then. A selector needs no such care.

## WAIT

Use `wait` to capture a page after it loads, or to follow the navigation after a click or a script.

| Request | Where | The event is of |
|---|---|---|
| `GET /app/chrome/tab/:id`, `capture.jpg`, `capture.html` | `?wait=load` | the current page, including events that already fired. |
| `POST /app/chrome/tab/` | `"wait": "load"` in the body | the page it opens. |
| `POST .../click`, `POST .../evaluate` | `"wait": "load"` in the body | the next navigation triggered by the action. |

Chrome sends each event once per page load. When a click changes the page without a navigation, give milliseconds instead:

```sh
npx wayuse chrome click 100 200 --wait 500
```

An event that does not come in 10 seconds is an error. Give a time too, to go on without the event:

```sh
npx wayuse chrome open https://example.com/ --detach --wait networkAlmostIdle --wait 3000
```

The first to come ends the wait, and either one is a success. A page that needs more than 10 seconds takes a longer time, such as `--wait load --wait 30000`.

- In a query, repeat it: `?wait=networkAlmostIdle&wait=3000`. In a body, give a list: `"wait": ["networkAlmostIdle", 3000]`.
- For `open`, the time begins as the page starts to come in. A site that does not answer in 10 seconds is an error.
- For `click` and `eval`, the time begins after the action.
- The `document.readyState` of a tab tells how far its page has loaded.

## COOKIES

Read and delete the cookies of the page a tab shows. HttpOnly cookies are among them, which a script of the page cannot read.

```sh
npx wayuse chrome cookie list           # names and attributes, without values
npx wayuse chrome cookie get sid        # the value of one
npx wayuse chrome cookie delete sid
npx wayuse chrome cookie clear          # every cookie of the page
```

The cookies are those Chrome sends to the URL of the page:

- A frame of another site keeps its cookies. `clear` does not sign you out of that site.
- A cookie for another path of the same site is not among them.
- Tabs of one context share their cookies, so a change shows in the others too.

## INSPECT THE NETWORK

`chrome inspect` prints the requests of a tab and their responses. It only watches, so use the page from the console or with other commands meanwhile.

Queries, headers and bodies often hold passwords and tokens. They are hidden unless you ask for them, as this example does:

```sh
npx wayuse chrome inspect --header set-cookie --req '*' > log.txt &
sleep 1
npx wayuse chrome click 640 480 --wait load
wait
```

```
2026-12-28T15:24:38.901Z 0000 (start) https://example.com/login
2026-12-28T15:24:39.036Z 0001 POST https://example.com/login
user=alice&password=secret
2026-12-28T15:24:39.038Z 0001 < HTTP/1.1 302 Found
2026-12-28T15:24:39.038Z 0001 < set-cookie: sid=abc; Path=/; HttpOnly
2026-12-28T15:24:39.038Z 0002 GET https://example.com/home?...
2026-12-28T15:24:39.041Z 0002 < HTTP/1.1 200 OK
2026-12-28T15:24:48.902Z 0000 (end) max-time 10000, 2/2 requests
```

A line has the time, the number of the request, and what it is about. The lines of `0000` tell that the recording has begun, and why it has ended.

| Option | Shows |
|---|---|
| `--url <pattern>` | Only the requests to these URLs. |
| `--query <name>` | These parameters of the URL, as `? name=value`. |
| `--header <name>` | These headers, as `> name: value` of the request and `< name: value` of the response. |
| `--req <type>` | The body of a request of this `Content-Type`, such as `application/json`. |
| `--res <type>` | The body of a response of this `Content-Type`. |
| `-o <dir>` | The names of the files that it [saves the bodies](#save-the-bodies) as. |
| `--max-time <msec>` | Ends after these milliseconds. The default is `10000`. |
| `--max-count <n>` | Ends once this many of the requests have a response or have failed. |

- `*` stands for any characters, and case does not matter. Quote it, as in `--url '*/api/*'`. Repeat an option to give another pattern.
- `--url` is compared from the `https://` to the end of the path, so `*.js` finds `/app.js?v=1` too. Write a `?` in the pattern to compare the query as well, as in `--url '*/api?*id=7*'`. `--query` does not choose requests, only what to show of them.
- A pattern that can match nothing is an error. A URL, a header and a type begin with a letter or `*`, so write `*/login`, not `/login`. A header may begin with a digit too, and has no `:`. A type is like `image/*` or `*json`, without its `; charset=utf-8`.
- A body is printed as UTF-8. Binary data is shown as its size alone, and `-o` saves it.
- With `auth: false`, `inspect` is unavailable.

To wait for the response of one request:

```sh
npx wayuse chrome inspect --url '*/api/login*' --max-count 1 --max-time 30000
```

A redirect counts as a response too.

The first of these to come ends `inspect`. The exit status is 0 every time, so read the last line to tell which it was:

| Last line | Meaning |
|---|---|
| `(end) max-time 10000, 3/40 requests` | The time is up. To watch for longer, give a longer time, such as `--max-time 3600000`. |
| `(end) max-count 1, 1/12 requests` | There are as many responses as `--max-count`. |
| `(end) detachedFromTarget, 3/40 requests` | The tab or Chrome has closed. |

`3/40 requests` means that `--url` chose 3 of the 40 requests of the page. With `0/40`, look at the pattern. With `0/0`, the page sent nothing.

Press Ctrl-C to end it earlier. No last line comes then.

To record a page from its first request, open an empty tab, start `inspect`, and then go to the page:

```sh
npx wayuse chrome open about:blank --detach --replace
npx wayuse chrome inspect > log.txt &
sleep 1
npx wayuse chrome eval 'void(location.href = "https://example.com/")' --wait load
```

Chrome does not report everything:

- A beacon that a page sends as it goes away, on `pagehide`, is missing. One sent on a click is there.
- A response that never ends, such as server-sent events, has no body.
- A window that the page opens is another tab.

### Save the bodies

`-o` saves the bodies that `--req` and `--res` choose, pictures and fonts too. Make the directory first:

```sh
mkdir bodies
npx wayuse chrome inspect --req '*' --res '*' -o bodies
```

```
2026-12-28T15:24:39.036Z 0001 POST https://example.com/api/login
2026-12-28T15:24:39.036Z 0001 > (saved 0001.json)
2026-12-28T15:24:39.038Z 0001 < HTTP/1.1 200 OK
2026-12-28T15:24:39.038Z 0001 < (saved 0001-login.json)
```

| Part of the name | Where it is from |
|---|---|
| `0001` | The number of the request. |
| `login` | The last part of the URL, for a response alone. If it is long, such as a hash, the part before it is used. |
| `json` | The `Content-Type`. If it tells no extension, text is `txt` and other data is `bin`. |

The numbers begin at 1 every time, and a file of the same name is replaced. Use another directory to keep the earlier files.

### Messages

A program can have the same from `ws://<host>/app/chrome/inspect`. It sends what it wants in the first message, as text. All but `tab` may be left out, and `maxTime` is then 10000:

```json
{"tab": "<id>", "url": ["*/api/*"], "header": ["set-cookie"], "query": ["lang"], "req": ["*"], "res": ["application/json"], "maxTime": 10000, "maxCount": 2}
```

The server then sends what happens, as text. `time` is in milliseconds, and `no` is the number of the request:

```json
{"time": 1798471751427, "no": 0, "start": {"url": "https://example.com/login"}}
{"time": 1798471751530, "no": 1, "request": {"method": "POST", "url": "https://example.com/api/login", "headers": []}, "body": true, "contentType": "application/json"}
{"time": 1798471751533, "no": 1, "response": {"status": 302, "statusText": "Found", "protocol": "http/1.1", "headers": [["set-cookie", "sid=abc"]]}}
{"time": 1798471751533, "no": 2, "request": {"method": "GET", "url": "https://example.com/api/home?", "query": [["lang", "ja"]], "headers": []}}
{"time": 1798471751600, "no": 2, "failure": "net::ERR_CONNECTION_RESET"}
{"time": 1798471751601, "no": 0, "end": {"reason": "max-count 2, 2/2 requests"}}
```

A `url` ends at its `?`, because a query often has a token in it. The parameters that you choose come in `query`, decoded:

| Request | `url` | `query` |
|---|---|---|
| `/home` | `/home` | |
| `/home?` | `/home?` | |
| `/home?token=x&lang=ja` | `/home?` | `[]` |
| The same, with `"query": ["lang"]` in the first message | `/home?` | `[["lang", "ja"]]` |

A header that you choose is sent as it is, so a `location` or a `referer` has its whole query.

After a message with `"body": true`, the next message is that body, as binary. `contentType` is the `Content-Type` of it, and is left out if there is none. `"body": false` stands for one that Chrome does not have.

The server closes the WebSocket with one of these codes:

| Code | Reason |
|---|---|
| `1000` | The recording has ended. The last message tells why. |
| `1008` | The first message is wrong, or there is no such tab. |
| `1011` | Chrome is not running, or it has gone away. |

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
