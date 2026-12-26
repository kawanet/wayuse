# VS Code

Use [Visual Studio Code](https://code.visualstudio.com/) in the browser, on the files of the container. It has a port of its own, and the console signs your browser in to it.

```ts
export default defineConfig({
    apps: {
        vscode: {},
    },
})
```

It needs [tokens](tokens.md) and the [console](console.md), so a build refuses it with `auth: false` or `console: false`.

## OPEN IT

VS Code listens on port 8000, on 127.0.0.1 inside the container. The server of wayuse does not relay it.
Bring the port to your machine first, for example with [SSH](terminal.md#ssh). The local port can be any free one.

```sh
ssh -N -L 8000:127.0.0.1:8000 wayuse-dev
```

For a browser on the host of the container, [samples/vscode/](../packages/build/samples/vscode/) publishes the port with `apps.redir`:

```ts
export default defineConfig({
    docker: {
        ports: [
            "127.0.0.1:9580:9580",
            "127.0.0.1:8000:18000",
        ],
    },
    apps: {
        vscode: {},
        redir: {ports: {18000: "127.0.0.1:8000"}},
    },
})
```

Then sign the browser in.

1. Choose VS Code on the console home page or from the header menu, or open `/console/vscode/`.
2. Enter the URL where your browser opens VS Code, such as `http://127.0.0.1:8000/`. The browser remembers it.
3. Press "Open VS Code". The tab goes on to VS Code, signed in.

After that, bookmark the URL of VS Code and open it directly. When it answers `Forbidden`, open it from the console again.

The server of wayuse does not know the URL that your browser uses, so the page asks for it.
The URL can say what to open, such as `http://127.0.0.1:8000/?folder=/workspaces/myproject`.

If the console says that VS Code has not started, try again a little later.

## THE PROGRAM

The image has the server of VS Code for the web, in `/opt/vscode-server`. Its version is the stable one of the day the image was built. Build the image again to update it.

The container runs it in the home directory of its user, or in the [workspace folder](container.md#workspace-folder) when the configuration gives one. That folder opens first.
The [home volume](container.md#home-volume) keeps the settings and the extensions.

Its warnings and errors go to the log of the container, which `docker logs` shows.
The editor is in English, whatever the language of the browser.

This is the editor for a browser, not a server for VS Code on the desktop.

## THE SIGN-IN

VS Code checks a token of its own, and knows nothing of the tokens of wayuse.

1. `/console/vscode/` calls `GET /app/vscode/token` with the token of wayuse, when you press the button.
2. The server returns the connection token of VS Code.
3. The page goes on to `<URL of VS Code>/?tkn=<token>`. VS Code keeps the token in a cookie, and takes it off the URL.

The connection token is made when the container starts, and stays in the container.
A browser signs in again after the container restarts, and stays signed in when VS Code alone does.

## WHO CAN USE IT

- VS Code has a terminal. Anyone with a token of wayuse can run commands as the user of the container, even without `terminal`.
- A browser that has signed in keeps its access until the container restarts, even if its token of wayuse expires.
- The cookie belongs to the host name, whatever the port. Two containers that a browser reaches under one host name take turns: opening one signs the other out.
