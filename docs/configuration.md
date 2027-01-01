# The configuration

`wayuse.config.ts` tells [@wayuse/build](../packages/build/README.md) what to install and how to run the container.

```ts
import {defineConfig} from "@wayuse/build"

export default defineConfig({
    output: {
        dir: "docker/wayuse",
    },
    docker: {
        // The container takes these from the host as it starts.
        env: {WAYUSE_JWT_PUBLIC_KEY: true, WAYUSE_SCREEN_OUTPUTS: true},
    },
    apps: {
        chrome: {},
    },
    terminal: {
        exec: {},
        run: {
            bash: {command: "/usr/bin/bash", description: "Open a Bash shell"},
        },
    },
})
```

## THE FILE

`npx wayuse build` reads the first of `wayuse.config.ts`, `wayuse.config.mjs` and `wayuse.config.js` in the current directory.
`-c` names another file. Without any of them, it stops with an error.
Node.js reads a `.ts` as the `type` of the nearest `package.json` says. With no `type`, it reparses the file as an ES module and prints a warning. A project of `"type": "commonjs"` takes `wayuse.config.mjs` instead.

The configuration may take values from the environment. `wayuse --env-file <file> build` sets them from a file first.

Set `output.dir` or pass `--dir` to override it. Relative output paths start in the current directory.
The command lists the [files it writes](container.md#build-directory).

## THE SAMPLE

The [quickstart sample](../packages/build/samples/quickstart/) enables Chrome and a Bash terminal. Its Compose file includes the generated `docker/wayuse/compose.yml`.

```sh
cp node_modules/@wayuse/build/samples/quickstart/wayuse.config.ts .
cp node_modules/@wayuse/build/samples/quickstart/docker-compose.yml .
```

To extend the sample without copying its TypeScript file, import the packaged `.mjs` version.

```ts
import config from "@wayuse/build/samples/quickstart/wayuse.config.mjs"

config.user!.sudo = true

export default config
```

## THE ITEMS

The table shows the defaults before applying the sample configuration.

| Item | Default | Meaning |
|---|---|---|
| `output.dir` | none | The build directory to write. Required, unless `--dir` gives it. |
| `output.runner` | `"compose"` | Generate launch files for `"compose"`, `"sh"` or `"devcontainer"`. See [build outputs](container.md#build-directory). |
| `docker.from` | `"ubuntu:26.04"` | Base image for the Dockerfile. See the [Debian](../packages/build/samples/debian-13/) and [Node.js](../packages/build/samples/node-26/) samples. |
| `docker.env` | the two server variables | [Environment variables](container.md#environment-variables) of the container, such as `{EDITOR: "vim"}`. A string is baked into the image, so no secrets. `true` takes the value of the host at startup. |
| `docker.ports` | `["127.0.0.1:9580:9580"]` | The ports the host publishes, each as `docker run -p` takes it. The default is the server, for this host alone. |
| `docker.hostname` | the id of the container | The host name in the container, as `docker run --hostname` gives it. Not with `docker.uts`. |
| `docker.uts` | none | `"host"` gives the container the host name of the host, as `docker run --uts=host` does. Not with `docker.hostname`. |
| `docker.shmSize` | enough for the screens | The size of `/dev/shm`, as `docker run --shm-size` gives it. |
| `docker.homeVolume` | `<project>_home_<user>` | Exact Docker [home volume](container.md#home-volume) name, independent of `output.runner`. |
| `docker.workspaceFolder` | none | Absolute path in the container, e.g. `"/workspaces/myproject"`. Binds the configuration file’s directory there, and [starts the container there](container.md#workspace-folder) instead of in the home. |
| `docker.volumes` | none | Bind mounts in `docker run -v` syntax, e.g. `"./downloads:/home/wayuse/Downloads"`. Relative paths start in the configuration file’s directory. Docker creates missing directories. |
| `docker.mounts` | none | Host binds in `--mount` syntax, e.g. `"type=bind,source=./documents,target=/home/wayuse/Documents,readonly"`. Same path rules, but the source must exist. |
| `devcontainer` | none | Properties of `devcontainer.json`, for `output.runner: "devcontainer"`. Each replaces the one of its name that a build writes. |
| `node.version` | the Node.js that runs `@wayuse/build` | Node.js in the image, as a full version. `"none"` installs none, for an image of `docker.from` that has Node.js, as in [samples/node-26/](../packages/build/samples/node-26/). |
| `apps.chrome` | not installed | Installs [Google Chrome](chrome.md), with its HTTP API and authenticated DevTools WebSocket relay. |
| `apps.chrome.channel` | `"stable"` | `"stable"`, `"beta"` or `"unstable"`. |
| `apps.chrome.env` | `{}` | Environment variables for Chrome alone. Baked into the image, so no secrets. |
| `apps.chrome.userAgent` | Chrome's own | Chrome's User-Agent. The client hints still name Linux, so use a [device](chrome.md#devices) to pass for another system. |
| `apps.chrome.devices` | none | [Devices](chrome.md#devices) that `chrome open --hold-window` can be, by name. |
| `apps.chrome.policies` | the two of the [sample](../packages/build/samples/quickstart/wayuse.config.ts) | Chrome's [managed policies](https://chromeenterprise.google/policies/). Given, they replace the defaults. |
| `apps.desktop` | not installed | Shows a launcher of desktop applications on every screen. Requires authentication, and lets any token holder run arbitrary commands. |
| `apps.firefox` | not installed | Installs [Firefox](https://www.firefox.com/), which the launcher of `apps.desktop` opens. |
| `apps.firefox.policies` | `{DontCheckDefaultBrowser: true, UserMessaging: {SkipOnboarding: true}}` | Firefox's [policies](https://mozilla.github.io/policy-templates/). Given, they replace the defaults. The [sample](../packages/build/samples/firefox/wayuse.config.ts) also accepts the terms of use. |
| `apps.opencode` | not installed | Runs the web UI of [opencode](opencode.md). Requires authentication and the console, and lets any token holder run arbitrary commands. |
| `apps.vscode` | not installed | Runs [VS Code](vscode.md) for the web. Requires authentication and the console, and lets any token holder run arbitrary commands. |
| `apps.redir` | not installed | Installs [redir](https://github.com/troglobit/redir) when at least one port is configured. |
| `apps.redir.ports` | `{}` | The ports to listen on, each with where it forwards to, such as `{8787: "host.docker.internal:8787"}`. |
| `timezone` | the time zone of the host that builds | IANA time zone of the container. |
| `user.name` | `"wayuse"` | The name of the user the container runs as. Its home is `/home/<name>`. |
| `user.uid` | the uid of the user that builds, or `1000` for one below it | The uid of that user. A directory the host mounts is then that user's in the container too. |
| `user.sudo` | `false` | Allow passwordless sudo for the container user. |
| `screen.outputs` | `1` | Number of screens (1–8). Override at startup with [`WAYUSE_SCREEN_OUTPUTS`](container.md#docker-compose). `0` builds an image [without a screen](container.md#without-a-screen). |
| `screen.width`, `screen.height` | `1280`, `960` | The size a screen has until a client resizes it. |
| `screen.minWidth`, `screen.minHeight` | `500`, `500` | The smallest size a client may resize a screen to. Chrome makes no narrower window. |
| `screen.maxWidth`, `screen.maxHeight` | `1920`, `1920` | The largest size a client may resize a screen to. |
| `screen.bgColor` | `"#94B5FF"` | The background color of every screen, in the form `"#RRGGBB"`. |
| `packages` | `[]` | Additional apt packages, fonts among them. |
| `auth` | tokens are checked | `false` allows anonymous HTTP access and disables JWT-protected WebSockets. |
| `auth.audience` | `"wayuse"` | The `aud` a token must carry. |
| `console` | in the image | `false` leaves the [console](console.md) out of the image. |
| `console.vars` | `icon` and `title` | What the [console](console.md#icon-and-title)'s pages show as their icon and title. |
| `console.terser` | `true` | Makes the console's scripts small with terser. |
| `console.apiTools` | `true` | `false` leaves the API Tools page out of the [console](console.md). |
| `console.signIn` | none | Where the [console](console.md#sign-in)'s entry sends a visitor without a token. |
| `terminal.exec` | off | `{}` lets token holders run arbitrary commands with `wayuse exec`. |
| `terminal.ssh` | off | `{}` enables [SSH](terminal.md#ssh) with public key authentication. |
| `terminal.ssh.inheritContext` | `false` | Start SSH sessions with [the same environment variables and directory as `exec` and `run`](terminal.md#environment-variables-and-the-directory). |
| `terminal.ssh.authorizedKeys` | none | Public keys that SSH lets in, as [the text of public key files](terminal.md#keys-in-the-image). |
| `terminal.run` | none | Token holders can start these [named commands](terminal.md#wayuse-run) from the console or `wayuse run`. |
| `terminal.run.<name>.command` | required | An executable path or a shell command line in the container. |
| `terminal.run.<name>.description` | none | One line shown beside the name. |
