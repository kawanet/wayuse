# @wayuse/build

[![npm version](https://img.shields.io/npm/v/@wayuse/build)](https://www.npmjs.com/package/@wayuse/build)

Generate a Dockerfile and launch files for Docker Compose, shell scripts or Dev Containers.

Follow the [Quickstart](https://github.com/kawanet/wayuse/blob/main/docs/quickstart.md) to start Chrome in a container and capture the screen.

## SYNOPSIS

Choose your browser settings, fonts and time zone in `wayuse.config.ts`.

```ts
import {defineConfig} from "@wayuse/build"

export default defineConfig({
    node: {
        version: "26.13.1",
    },
    apps: {
        chrome: {
            channel: "stable",
            env: {LANGUAGE: "ja"},
        },
    },
    timezone: "Asia/Tokyo",
    packages: [
        "fonts-noto-cjk",
        "fonts-noto-color-emoji",
        "fonts-noto-core",
        "fonts-morisawa-bizud-gothic",
        "fonts-morisawa-bizud-mincho",
    ],
})
```

Build the image and run it with the public key from the Quickstart.

```sh
npm install -D wayuse @wayuse/build
npx wayuse build -d docker/wayuse
docker build -t my-wayuse docker/wayuse
docker run --rm --shm-size 400m \
    -p 127.0.0.1:9580:9580 \
    --env-file ~/.config/wayuse/server.env \
    -v my-wayuse-home:/home/wayuse \
    my-wayuse
```

## CONFIGURATION

Start from [the quickstart sample](samples/quickstart/wayuse.config.ts) or customize your own image.

| Feature | Example |
|---|---|
| Base image | `docker: {from: "debian:trixie"}` |
| Environment variables | `docker: {env: {EDITOR: "vim", WAYUSE_JWT_PUBLIC_KEY: true, WAYUSE_SCREEN_OUTPUTS: true}}` |
| Persistent home | `docker: {homeVolume: "myproject_home"}` |
| Start in the project | `docker: {workspaceFolder: "/workspaces/myproject"}` |
| Host files | `docker: {volumes: ["./downloads:/home/wayuse/Downloads"]}` |
| Screens | `screen: {outputs: 2, width: 1920, height: 1080}` |
| No screen | `screen: {outputs: 0}` |
| Desktop launcher | `apps: {desktop: {}}` |
| Firefox in the launcher | `apps: {desktop: {}, firefox: {}}` |
| opencode | `apps: {opencode: {}}` |
| VS Code | `apps: {vscode: {}}` |
| SSH | `terminal: {ssh: {}}` |
| Direct commands | `terminal: {exec: {}}` |
| Named commands | `terminal: {run: {bash: {command: "/usr/bin/bash"}}}` |

See the [configuration reference](https://github.com/kawanet/wayuse/blob/main/docs/configuration.md#the-items) for all options and defaults.

## COMMAND

```
Usage: wayuse-build [options]
  -c, --config <file>  read a configuration file (default: wayuse.config.ts, .mjs or .js)
  -d, --dir <dir>      write build files here (required unless output.dir is set)
  --runner <runner>    compose, sh or devcontainer (default: output.runner, or compose)
  -v, --version        show the package version
  -h, --help           show this help
```

## CONTAINER

Choose a runner with `output.runner` or `--runner`. Each writes its launch files beside the Dockerfile.

| Runner | Files | Sample |
|---|---|---|
| `"compose"` (default) | `compose.yml` | [Docker Compose](samples/quickstart/docker-compose.yml) |
| `"sh"` | `docker-build.sh` and `docker-run.sh` | [Shell scripts](samples/runner-sh/wayuse.config.ts) |
| `"devcontainer"` | `devcontainer.json` | [Dev Container with Node.js](samples/devcontainer-node-26/wayuse.config.ts) |

For Compose, include the generated service in your project's `docker-compose.yml`.

```yaml
include:
  - "docker/wayuse/compose.yml"
```

With `output.runner` set to `"sh"`, use the generated scripts instead.

```sh
docker/wayuse/docker-build.sh
docker/wayuse/docker-run.sh
```

To install a tool at startup, add a script under `/etc/xdg/wayuse/poststart.d/`.

```sh
# /etc/xdg/wayuse/poststart.d/10-claude.sh
claude --version >/dev/null 2>&1 || curl -fsSL https://claude.ai/install.sh | bash
```

Open a development server running on the host and capture the screen.

```sh
npx wayuse chrome open http://host.docker.internal:8787/ --detach --replace
npx wayuse slot capture -o screen.png
```

The [container guide](https://github.com/kawanet/wayuse/blob/main/docs/container.md) covers startup scripts and host networking.
The [Chrome guide](https://github.com/kawanet/wayuse/blob/main/docs/chrome.md) covers its tabs and DevTools.

## SEE ALSO

- https://github.com/kawanet/wayuse
