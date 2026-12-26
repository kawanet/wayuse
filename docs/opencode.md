# opencode

Use the web UI of [opencode](https://opencode.ai/) in the container. It has a port of its own, and the console signs your browser in to it.

```ts
export default defineConfig({
    apps: {
        opencode: {},
    },
})
```

It needs [tokens](tokens.md) and the [console](console.md), so a build refuses it with `auth: false` or `console: false`.

## OPEN IT

opencode listens on port 4096, on 127.0.0.1 inside the container. The server of wayuse does not relay it.
Bring the port to your machine first, for example with [SSH](terminal.md#ssh). The local port can be any free one.

```sh
ssh -N -L 4096:127.0.0.1:4096 wayuse-dev
```

For a browser on the host of the container, [samples/opencode/](../packages/build/samples/opencode/) publishes the port with `apps.redir`:

```ts
export default defineConfig({
    docker: {
        ports: [
            "127.0.0.1:9580:9580",
            "127.0.0.1:4096:14096",
        ],
    },
    apps: {
        opencode: {},
        redir: {ports: {14096: "127.0.0.1:4096"}},
    },
})
```

Then sign the browser in.

1. Choose OpenCode on the console home page or from the header menu, or open `/console/opencode/`.
2. Enter the URL where your browser opens opencode, such as `http://127.0.0.1:4096/`. The browser remembers it.
3. Press "Open opencode". The tab goes on to opencode, signed in.

After that, bookmark the URL of opencode and open it directly. When opencode asks to connect to a server again, open it from the console.

The server of wayuse does not know the URL that your browser uses, so the page asks for it.
The page of opencode also names `opencode pair`. Do not use it here. It starts another opencode, and its link is for that one.

If the console says that opencode has not started or is not running, try again a little later. The first start with a new home volume downloads opencode.

## THE PROGRAM

The container runs `opencode serve` in the home directory of its user, or in the [workspace folder](container.md#workspace-folder) when the configuration gives one.
Its first start installs opencode with the official installer, as `~/.opencode/bin/opencode`. The [home volume](container.md#home-volume) keeps the program, the sessions and the settings.

The `opencode` command in a terminal is the same program. Update it there, then restart the container.

```sh
npx wayuse exec bash -c '~/.opencode/bin/opencode upgrade'   # with terminal.exec enabled
```

The warnings and errors of opencode go to the log of the container, which `docker logs` shows.

Connect a model provider in the settings of opencode, or pass its API key when the container starts, e.g. `docker run -e ANTHROPIC_API_KEY`.

## THE SIGN-IN

opencode checks a token of its own, and knows nothing of the tokens of wayuse.

1. `/console/opencode/` calls `POST /app/opencode/pair` with the token of wayuse, when you press the button.
2. The server asks opencode for a pairing code, and returns it. The code works once, within 5 minutes.
3. The page goes on to `<URL of opencode>/auth/connect/<code>`. opencode trades the code for its own token, and keeps it in the browser.

The password of `opencode serve` is made when the container starts, and stays in the container.
A browser signs in again after the container restarts, and stays signed in when opencode alone does.

## WHO CAN USE IT

- opencode runs commands. Anyone with a token of wayuse can run them as the user of the container, even without `terminal`.
- A browser that has signed in keeps its access until the container restarts, even if its token of wayuse expires.
