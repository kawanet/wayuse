# The console

Watch and control the container's screens from your browser, and open its terminal and installed apps.

Open `http://127.0.0.1:9580/` in your browser. The server redirects to `/console/`.

An image has a page only if it has what the page needs.

| Page | Needs | What it is |
|---|---|---|
| `/console/` | | Prompts for a token if needed, then shows the console home. |
| `/console/monitor/` | [A screen](container.md#without-a-screen) | View the host load and click a screenshot to interact with that screen. |
| `/console/clipboard/` | A screen | Read from or send to the container's clipboard beside VNC, and copy to the local clipboard. |
| `/console/desktop/#!?slot=HEADLESS-1` | A screen | View and control one screen over VNC. |
| `/console/terminal/` | `terminal.run` | Redirects to the console home. Choose a [named command](terminal.md#wayuse-run) there. |
| `/console/opencode/` | `apps.opencode` | Opens [opencode](opencode.md) at its own URL, signed in. |
| `/console/vscode/` | `apps.vscode` | Opens [VS Code](vscode.md) at its own URL, signed in. |
| `/console/api/` | `console.apiTools`, on by default | Try [API](api.md) requests and see the corresponding `wayuse` commands. |

Open Menu in the header to switch pages or return to Console Home. The menu lists screens, commands from `terminal.run`, API Tools and the installed apps. Empty groups are omitted.

The address of API Tools names the endpoint on show, such as `/console/api/#!?method=POST&endpoint=/app/chrome/tab/`. Share it to open the page with that endpoint chosen. No request is sent until you press Run.
Without `method`, the first endpoint of the path is chosen: `#!?endpoint=/app/chrome/tab/` is `GET`. Leave out the path that a reverse proxy adds.

Choose `WS /app/chrome/inspect` in API Tools to [inspect the network](chrome.md#inspect-the-network) of a tab. After you press Run, use the page in another window. Each message is shown below the one before. Press Stop to end it earlier.

A body that you choose with `req` or `res` is a link below its message:

| Body | Link |
|---|---|
| JSON, or a picture such as JPEG and PNG | Opens in a new tab. |
| Other text, such as HTML and SVG | Opens in a new tab as plain text, so no script in it runs. |
| Other binary data | Downloads as a file, named [as `-o` does](chrome.md#save-the-bodies). |

Text is read as UTF-8. The links work until the next Run.

Set `console: false` to serve only the API and leave `htdocs/` empty.

The console stores the token in `localStorage` under `wayuse:jwt`.
Sign in with `/console/#!?jwt=<JWT>`. The browser omits the fragment from HTTP requests.
With the [signing profile](profiles.md#keys), run `npx wayuse --profile sign jwt sign --sub alice --format url` to create a link.
Console pages are public. API calls require a token.

## SIGN IN

By default, users paste a token to sign in. You can redirect them to your own sign-in page instead.

```ts
export default defineConfig({
    console: {
        signIn: "/sign-in/?next=",
    },
})
```

The console appends the encoded return path to `signIn`. For example, opening `/some/prefix/console/` redirects to

```
/sign-in/?next=%2Fsome%2Fprefix%2Fconsole%2F%23!%3Fjwt%3D
```

The sign-in page appends the JWT to the return path and redirects the browser there.

```
/some/prefix/console/#!?jwt=<JWT>
```

- Host the sign-in page on the same origin as the console. Relative URLs resolve against the console URL.
- The page must go only to a path of its own site. Such a path starts with `/` and has none of `/`, `\`, a tab or a line break as its second character. As a regular expression, `/^\/[^\/\\\t\r\n]/`. A browser reads `/\example.com` as it reads `//example.com`, as another site, and the token would go there.
- If the server rejects the returned token, the console prompts for a token to avoid a redirect loop.
- If a token expires during use, the console returns to the login page.

## ICON AND TITLE

Set the header icon and title in `wayuse.config.ts`. The title also appears in the browser tab.

```ts
export default defineConfig({
    console: {
        vars: {
            icon: "🚀",
            title: "my-wayuse",
        },
    },
})
```

`wayuse build` writes the values into the pages, where their HTML has `{{icon}}` and `{{title}}`. The image has the pages as they are shown.

- HTML references to scripts, stylesheets and SVGs use `?_={{version}}` to refresh cached assets on upgrade. The default is the version of `@wayuse/build`. Set `console.vars.version` to override it.
- A value is text. A tag in it is shown as it is written.
- An empty string is a value, and shows nothing. Without a value, the icon is the blue W and `title` is `wayuse`.
- Anyone can read a value in the page, as the pages need no token. `GET /wayuse/config` does not have them.

## CUSTOM

Every page loads a style sheet and a script from `custom/`, beside `console/`. Both are empty in the image, for a user of the image to put its own in their place.

| URL | In the image |
|---|---|
| `/custom/styles.css` | `/opt/wayuse/htdocs/custom/styles.css` |
| `/custom/script.js` | `/opt/wayuse/htdocs/custom/script.js` |

A page loads them after its own. A rule of the style sheet wins over one of the same weight, and the script runs after the page's.
The `<body>` of each page has an id, which tells the pages apart for both:

| Page | `<body id>` |
|---|---|
| `/console/` | `wayuse-login` |
| `/console/monitor/` | `wayuse-monitor` |
| `/console/clipboard/` | `wayuse-clipboard` |
| `/console/api/` | `wayuse-api` |
| `/console/desktop/` | `wayuse-vnc` |
| `/console/terminal/` | `wayuse-terminal` |
| `/console/opencode/` | `wayuse-opencode` |
| `/console/vscode/` | `wayuse-vscode` |

- The two files are replaced by a directory mounted over `/opt/wayuse/htdocs/custom`, or by a web server in front that answers `/custom/` itself.
- The ids and the names of the two files are what the pages keep. The classes and the structure inside a page may change with any version.
- The monitor draws its screens after it has loaded. A script waits for an element it wants.
- The script runs in the page, so it can read the token the page keeps.

## FILES

`@wayuse/build` writes the console into the build directory as `rootfs/opt/wayuse/htdocs/console/`, laid out as its URLs are.
The image has it as `/opt/wayuse/htdocs/console/`, and [@wayuse/server](../packages/server/README.md) serves that `htdocs/`.

| Under `console/` | What it is |
|---|---|
| `index.html`, `<page>/index.html` | The pages. |
| `css/` | Their styles. |
| `images/` | Their icons and pictures. |
| `js/` | Their scripts, made small with terser unless `console.terser` is false. |
| `vendor/novnc.js` | [noVNC](https://github.com/novnc/noVNC), bundled into one file when the build directory is written. It is under the MPL 2.0, and its notices stay in the file. |
| `config.json` | Console settings loaded before sign-in. |
| `vendor/html-ele.js` | [html-ele](https://github.com/kawanet/html-ele), bundled the same way. The pages build their elements with it. |
| `vendor/xterm.js`, `vendor/xterm-addon-fit.js` | [xterm.js](https://github.com/xtermjs/xterm.js) and its fit addon, from the builds for the browser in their packages. They are under the MIT license, and their notices stay in the files. |
| `vendor/xterm.css` | The style sheet of xterm.js, as its package has it. |

The three files of xterm.js are there only with `terminal.run`.

Beside `console/`, the `htdocs/` of an image has [custom/](#custom), and `favicon.ico` for the browser.
The server serves files under `--htdocs` before checking API routes or tokens. Keep API paths such as `slot/` clear.
A directory that has an `index.html` is redirected to its URL with a `/` at the end.

## ANOTHER WEB SERVER

The console is files and calls to the API, so another web server can serve it. Three things hold wherever it is served from:

- A page takes everything ahead of `console/` in its own URL as the root of the API. `/some/prefix/console/monitor/` calls `/some/prefix/slot/`.
- The API is on the origin of the pages. The server sends no CORS headers.
- The pages open WebSockets under the same root, such as `wayvnc/<slot>` and `run`, with [one-time tickets](tokens.md#the-server).
