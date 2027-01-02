# The container

What [@wayuse/build](../packages/build/README.md) writes, and how its image runs.

The examples are of a project in the directory `myproject`, with the [sample](configuration.md#the-sample) of @wayuse/build copied into it.

## BUILD DIRECTORY

`npx wayuse build` writes the build directory, `docker/wayuse` in the sample. Among its files:

| File | What it is |
|---|---|
| `Dockerfile` | Instructions for building the image. |
| `compose.yml` | The service for [Docker Compose](#docker-compose). Only with `output.runner: "compose"`, the default. |
| `docker-build.sh`, `docker-run.sh` | The image and the container for a host [without Docker Compose](#without-docker-compose). Only with `output.runner: "sh"`. |
| `devcontainer.json` | The container for an editor that opens a [dev container](#dev-container). Only with `output.runner: "devcontainer"`. |
| `rootfs/` | What the image has, laid out as its file system. |
| `rootfs/opt/wayuse/wayuse.config.json` | The configuration the server reads at startup, with defaults filled in. |
| `rootfs/opt/wayuse/package.json` | What npm installs into the image. |
| `rootfs/opt/wayuse/service.d/` | One script per process the container keeps running: see [STARTUP](#startup). |
| `rootfs/opt/wayuse/htdocs/console/` | The [console](console.md#files). The server serves `htdocs/` without a token. |

`--runner` builds for another runner than `output.runner` names, such as `npx wayuse build --runner sh`.

A build writes `rootfs/opt/wayuse/` anew, and its other files over those of the build before.
`rootfs/opt/wayuse/` has a `.gitignore`, so git keeps none of it.
Outside `rootfs/opt/wayuse/`, a file stays when the option that wrote it is removed. Remove it by hand.

The image installs @wayuse/server and the `wayuse` CLI from npm.
The `package.json` that the sample's build writes:

```json
{
  "name": "wayuse-image",
  "private": true,
  "dependencies": {
    "@wayuse/server": "^0.11",
    "html-slim": "^0.5.1",
    "node-pty": "1.2.0-beta.19",
    "wayuse": "^0.11"
  }
}
```

`html-slim` is there for `apps.chrome` alone. `node-pty` is installed for `terminal.exec` or `terminal.run`.

@wayuse/build bundles [noVNC](https://github.com/novnc/noVNC) into the console, as `console/vendor/novnc.js`, for the console's desktop page.
noVNC is under the MPL 2.0. It comes from its own package and is in none of wayuse's, and its notices stay in the bundle.
[xterm.js](https://github.com/xtermjs/xterm.js) goes there the same way, as `console/vendor/xterm.js`, for the console's terminal page. It is under the MIT license.

## STARTUP

For each phase, the container runs scripts from `/opt/wayuse/` (image) then `/etc/xdg/wayuse/` (project), in name order within each directory.

| Directory | When its `*.sh` run | If one fails |
|---|---|---|
| `environment.d/` | Before everything else, read into the start script with `.`. | The container ends. |
| `prestart.d/` | Before the services, one at a time. | The container ends. |
| `poststart.d/` | In the background alongside the services. | The log names it. |
| `service.d/` | Under the process supervisor. | It is started again. |

With [SSH](terminal.md#ssh) enabled, `/opt/wayuse/prestart.d/ssh-host-key.sh` creates the host key once in `~/.config/wayuse/ssh/`. Containers sharing the home volume also share this identity.

Scripts run at every start as the configured user (`wayuse` by default) with the container environment.
A file needs no mode of its own, and a name that does not end in `.sh` is left alone.
Outside `environment.d`, a file is run as `bash <file>`.
In the two `service.d` directories, a name with a space in it is left alone as well, and the log names it.
The screen is not there yet while `prestart.d` runs, so what needs the screen goes in one of the others.

`/home/wayuse` is a volume that outlives the container, so what a script puts there is there the next time, and a guard of its own is what keeps it from doing the work twice:

```sh
# /etc/xdg/wayuse/poststart.d/10-claude.sh
claude --version >/dev/null 2>&1 || curl -fsSL https://claude.ai/install.sh | bash
```

`~/.local/bin` is on the `PATH` of the server and of every command it runs, so what lands there is what `wayuse exec` finds.

A project bakes a script into the image by writing it under the build directory, outside `rootfs/opt/wayuse/`:

```sh
mkdir -p docker/wayuse/rootfs/etc/xdg/wayuse/poststart.d
cp 10-claude.sh docker/wayuse/rootfs/etc/xdg/wayuse/poststart.d/
npx wayuse build
docker compose --env-file ~/.config/wayuse/server.env up -d --build
```

Or it mounts a directory of its own over one of them, and builds nothing:

```yaml
services:
  wayuse:
    volumes:
      - "./poststart.d:/etc/xdg/wayuse/poststart.d:ro"
```

`docker-run.sh` takes the same as options of `docker run`:

```sh
docker/wayuse/docker-run.sh -v "$PWD/poststart.d:/etc/xdg/wayuse/poststart.d:ro"
```

## ENVIRONMENT FILES

A file in `environment.d/` sets variables for the whole container. Every variable it sets is exported:

```sh
# /etc/xdg/wayuse/environment.d/10-project.sh
EDITOR=nano
TZ=${TZ:-Asia/Tokyo}
```

The services have them, and so does what `wayuse exec` and `wayuse run` start. SSH has them with [`inheritContext`](terminal.md#ssh). `docker compose exec` and the terminal of an editor do not.

The file is a shell script, so it wins over the environment of the container, `docker run -e` among it. Write `NAME=${NAME:-value}` to keep a value that the container was given.

## DOCKER RUN

| `docker run` | Meaning |
|---|---|
| `--shm-size <size>` | sway uses `/dev/shm` for screens. The build calculates its size from the maximum screen dimensions unless you set `docker.shmSize`. |
| `-e WAYUSE_SCREEN_OUTPUTS=<n>` | The number of screens, `HEADLESS-1` and up, from 1 to 8. Default: `screen.outputs`. Given another number, @wayuse/server answers every request with `503`. An image [without a screen](#without-a-screen) takes `0` alone. |
| `-e WAYUSE_JWT_PUBLIC_KEY=<key>` | The key @wayuse/server verifies tokens with. Without it, the server answers every request with `503`. |
| `-v <volume>:/home/wayuse` | Keeps the home of `wayuse` when the image is rebuilt. Chrome's profile is in it. |
| `--hostname <name>` or `--uts=host` | Optional. `GET /wayuse/status` then reports that name, or the host's, in place of the container's id. `docker.hostname` or `docker.uts` of the configuration gives it. |

The container runs as `user.name` (default `wayuse`), with home `/home/<name>` and `~/.local/bin` first on `PATH`.
The default UID is the host user’s UID, with a minimum of 1000. A matching user in the base image must have the configured UID.
On Linux, matching UIDs preserve file ownership on writable bind mounts.

The image includes `/usr/local/bin/wayuse`. It connects to the local server by default and reads `WAYUSE_JWT`.
The supervisor restarts D-Bus, sway, the server and any configured application. Each screen’s wayvnc process restarts independently.
tini is PID 1 in the image, so `--init` is not needed.

| Port | Listener |
|---|---|
| 9580 | @wayuse/server. Publish it with `-p` to reach the container from outside |
| 9222 | [Chrome DevTools Protocol](chrome.md#devtools), on 127.0.0.1 inside the container |
| 4096 | [opencode](opencode.md), on 127.0.0.1 inside the container. The server does not relay it |
| 8000 | [VS Code](vscode.md), on 127.0.0.1 inside the container. The server does not relay it |
| 5900 + n | wayvnc for `HEADLESS-n`, on 127.0.0.1 inside the container |

## ENVIRONMENT VARIABLES

`docker.env` of the configuration sets variables for the whole container: the server, the terminal and the applications.

Without `docker.env`, the container takes `WAYUSE_JWT_PUBLIC_KEY` and `WAYUSE_SCREEN_OUTPUTS` from the host as it starts.
`screen.outputs: 0` leaves the second one out.

A `docker.env` of your own replaces both. Name them there to keep them. `{}` passes nothing.

```ts
const editor = "vim"

export default defineConfig({
    docker: {
        env: {
            EDITOR: editor,
            WAYUSE_JWT_PUBLIC_KEY: true,
            WAYUSE_SCREEN_OUTPUTS: true,
        },
    },
    packages: [editor],
})
```

The configuration is TypeScript, so a value can come from the environment of the build, such as `process.env.EDITOR ?? "vim"`.

A build writes them to the `Dockerfile` as `ENV`, each value as it is. A `$` in a value is not expanded.
The image keeps the values. Give a secret to the container when it starts instead.

With `true` in place of a string, the container takes the value of the host as it starts. The image has no value of it.

```ts
docker: {
    env: {WAYUSE_JWT_PUBLIC_KEY: true, WAYUSE_SCREEN_OUTPUTS: true, ANTHROPIC_API_KEY: true},
},
```

| `output.runner` | What passes the value |
|---|---|
| `"compose"` | `environment` of `compose.yml`, from the shell or from the file of `docker compose --env-file` |
| `"sh"` | `-e` of `docker-run.sh`, from its environment |
| `"devcontainer"` | `-e` in `runArgs` of `devcontainer.json`, from the process that starts the container |

A name that the host does not set is unset in the container, also when the base image has it.

A variable takes the first value it has in this order:

1. `docker run -e`, `environment` of Docker Compose, `containerEnv` of `devcontainer.json` or a name with `true`
2. A string of `docker.env`
3. The base image of `docker.from`

`LANG` is `C.UTF-8` when none of them sets it. Any other locale must be in the image, for example from `packages: ["locales-all"]`.
A build refuses the variables that the container sets itself, such as `PATH` and `HOME`.

## HOME VOLUME

The user's home `/home/<user>` is stored in `<project>_home_<user>` by default.
The build derives `<project>` from the configuration directory's name using Docker Compose's naming rules.
The volume name stays the same when you switch runners. Compose adds no project prefix, even with `-p`.

For example, two repositories with `docker/wayuse/wayuse.config.ts` and the default user share `wayuse_home_wayuse` on the same Docker host.
Use a project-specific name to share a home across worktrees of the same project.

```ts
docker: {
    homeVolume: "myproj_home",
},
```

Avoid `docker compose down -v` if you want to keep the shared home.

## WORKSPACE FOLDER

The container starts in the user's home, and has no files of the project by default.
`docker.workspaceFolder` binds the directory of the configuration at a path in the container.
The server, the terminal and the applications start there:

```ts
docker: {
    workspaceFolder: "/workspaces/myproject",
},
```

The path is the same with every runner, whatever name the directory has on the host, such as that of a worktree.

| `output.runner` | Where the bind is |
|---|---|
| `"compose"` | `volumes` of `compose.yml` |
| `"sh"` | `--mount` of `docker-run.sh` |
| `"devcontainer"` | `workspaceMount` and `workspaceFolder` of `devcontainer.json` |

Without it, an editor that opens a dev container binds the folder at `/workspaces/<folder>` by itself, and the container still starts in the home.

## WITHOUT A SCREEN

Set `screen.outputs` to `0` for a container that has no screen, such as one for terminal commands alone:

```ts
screen: {
    outputs: 0,
},
```

The image is smaller, as it has neither sway nor what comes with it. The terminal, SSH and the rest of the API are the same.
The build refuses an application that needs a screen, such as Chrome.
`WAYUSE_SCREEN_OUTPUTS` cannot add a screen to this image. Change `screen.outputs` and build it again.

## DOCKER COMPOSE

For the sample, on a host named `myhost`, a build writes this `compose.yml`. Its header comments are left out here:

```yaml
volumes:
  # The home of wayuse outlives the image, with Chrome's profile in it.
  home_wayuse:
    name: "myproject_home_wayuse"

services:
  wayuse:
    build:
      context: "."
    hostname: "myhost-wayuse"
    # sway keeps the screens in /dev/shm.
    shm_size: "400m"
    extra_hosts:
      # A server on this host is http://host.docker.internal:<port>/
      - "host.docker.internal:host-gateway"
    ports:
      # From this host alone, the console is http://127.0.0.1:9580/console/
      - "127.0.0.1:9580:9580"
    environment:
      # The values come from the shell or from the file of --env-file.
      - "WAYUSE_JWT_PUBLIC_KEY"
      - "WAYUSE_SCREEN_OUTPUTS"
    volumes:
      - "home_wayuse:/home/wayuse"
```

It gives the container what the [`docker run` table](#docker-run) names.
The `-e` variables there come only for the [names that `docker.env` has with `true`](#environment-variables). The sample has the two of the default.

Use the public key from [server.env](profiles.md#keys):

```sh
docker compose --env-file ~/.config/wayuse/server.env up -d --build
```

To choose the number of screens at startup:

```sh
WAYUSE_SCREEN_OUTPUTS=2 docker compose --env-file ~/.config/wayuse/server.env up -d --build
```

Configure port mappings with `docker.ports` and the container hostname with `docker.hostname` or `docker.uts`.
For example, `"0.0.0.0:9580:9580"` lets other machines on your network use the server.

The service is `wayuse`. Compose uses the volume key `home_wayuse` to refer to the [home volume](#home-volume):

| | In `myproject` |
|---|---|
| Image | `myproject-wayuse` |
| Container | `myproject-wayuse-1` |
| Volume | `myproject_home_wayuse` |

A build writes `compose.yml` again, so a setting of the project's own goes in the project's compose file, under `wayuse`.
Docker Compose merges it into the service of `compose.yml`. A variable written there wins over the shell and the file:

```yaml
include:
  - "docker/wayuse/compose.yml"

services:
  wayuse:
    environment:
      WAYUSE_SCREEN_OUTPUTS: "2"
```

## WITHOUT DOCKER COMPOSE

[samples/runner-sh/](../packages/build/samples/runner-sh/) sets `output.runner` to `"sh"` to write two scripts without a `compose.yml`:

```ts
output: {dir: "docker/wayuse", runner: "sh"},
```

With this setting and the [quickstart configuration](configuration.md#the-sample), the generated `docker-run.sh` on host `myhost` looks like this (header omitted).

```sh
# A value in the environment wins, such as one that EnvironmentFile= of a systemd unit gives.
export WAYUSE_IMAGE=${WAYUSE_IMAGE:-"myproject-wayuse"}

# The container gets the variables named here alone, so a private key in the environment stays out.
exec docker run --rm --name myproject-wayuse-1 \
    --shm-size 400m \
    --add-host host.docker.internal:host-gateway \
    -p "127.0.0.1:9580:9580" \
    --hostname "myhost-wayuse" \
    -e WAYUSE_JWT_PUBLIC_KEY \
    -e WAYUSE_SCREEN_OUTPUTS \
    -v myproject_home_wayuse:/home/wayuse \
    "$@" \
    "$WAYUSE_IMAGE"
```

The scripts derive the image and container names from the configuration directory. Supply the public key through the environment or a systemd `EnvironmentFile=`.

`WAYUSE_IMAGE` gives the image another name. Give the same one to both scripts:

```sh
WAYUSE_IMAGE=my-wayuse docker/wayuse/docker-build.sh
WAYUSE_IMAGE=my-wayuse docker/wayuse/docker-run.sh
```

Their arguments go to `docker build` and `docker run` as options. A variable given with `-e` there wins over the script's:

```sh
docker/wayuse/docker-build.sh --pull
docker/wayuse/docker-run.sh -e WAYUSE_SCREEN_OUTPUTS=2
```

To change an option they already give, write a script of the project's own.

## DEV CONTAINER

`output.runner: "devcontainer"` of the configuration has a build write `devcontainer.json`, and no `compose.yml`.
[samples/devcontainer/](../packages/build/samples/devcontainer/) writes it into `.devcontainer`, where an editor looks for it:

```ts
output: {dir: ".devcontainer", runner: "devcontainer"},
```

For that sample, a build writes this `devcontainer.json`. Its header comment is left out here:

```json
{
  "build": {
    "dockerfile": "Dockerfile"
  },
  "overrideCommand": false,
  "remoteUser": "wayuse",
  "runArgs": [
    "--shm-size=400m",
    "--add-host=host.docker.internal:host-gateway",
    "-e", "WAYUSE_JWT_PUBLIC_KEY",
    "-e", "WAYUSE_SCREEN_OUTPUTS"
  ],
  "appPort": [
    "127.0.0.1:9580:9580"
  ],
  "mounts": [
    "source=myproject_home_wayuse,target=/home/wayuse,type=volume"
  ]
}
```

It gives the container what the [`docker run` table](#docker-run) names.
`overrideCommand` keeps the command of the image, which starts the server.
`remoteUser` is the user of the container. An image of `docker.from` may name another, as the images of Dev Containers do.
[samples/devcontainer-debian-13/](../packages/build/samples/devcontainer-debian-13/) builds on one of those, and runs as its user `vscode`.
[samples/devcontainer-node-26/](../packages/build/samples/devcontainer-node-26/) builds on one that has Node.js, and runs as its user `node`.
The [home volume](#home-volume) has the same name as with the other runners.
On Linux, an editor may give the user of the container the uid of the user on the host. The image runs with that uid too.

`devcontainer` of the configuration takes properties of `devcontainer.json`.
Each replaces the whole property of its name that a build writes.
To add an option to `runArgs`, copy the ones the build wrote, and add it to them:

```ts
devcontainer: {
    runArgs: [
        "--shm-size=400m",
        "--add-host=host.docker.internal:host-gateway",
        "-e", "WAYUSE_JWT_PUBLIC_KEY",
        "-e", "WAYUSE_SCREEN_OUTPUTS",
        "--env-file=${localWorkspaceFolder}/.env",
    ],
},
```

That `--env-file` gives the container the public key from a file in the folder, where the host does not set the variable:

```sh
npx wayuse --profile sign jwt public-key -o .env
```

`--env-file` passes on every line of the file. Keep the private key out of it.
A `--shm-size` copied there no longer follows the size of the screens.

## TEST A SAMPLE

The [Samples workflow](../.github/workflows/samples.yml) runs the samples in its test matrix on demand.
To repeat one job locally, install Docker with Compose, curl and jq. With port 9580 free, run these commands from the repository root.

```sh
npm install
./builder/test-sample.sh runner-sh
```

Use any directory name from [samples/](../packages/build/samples/).
The test image installs the server and CLI from tarballs packed from the checkout. A regular build still installs them from npm.
The test disables authentication and omits `terminal.exec` and `terminal.run`, which require it.
It checks for a hostname from `GET /wayuse/status` and at least one screen from `GET /slot/`, then removes the container and its home volume.

## A SERVER ON THE HOST

A development server on the host, such as `wrangler dev`, is opened in the container as `http://host.docker.internal:<port>/`.
On Linux a container does not reach the host's `127.0.0.1`, so two things are needed.

1. The generated launch files already map `host.docker.internal` to the host. For a manual `docker run`, pass `--add-host host.docker.internal:host-gateway`.

2. Make the server listen on more than `127.0.0.1`, which is where `wrangler dev`, like most development servers, listens by default:

   ```sh
   npx wrangler dev --ip 0.0.0.0 --port 8787
   ```

Then the page opens and is captured as any other:

```sh
npx wayuse chrome open http://host.docker.internal:8787/ --detach --replace
npx wayuse slot capture -o screen.png
```

The address the server on the host listens on decides who reaches it:

| The server on the host listens on | From the container |
|---|---|
| `0.0.0.0` | Reached. The network the host is on reaches it too. |
| the address of Docker's bridge, which `ip -4 addr show docker0` tells, such as `172.17.0.1` | Reached, and by the containers alone. |
| `127.0.0.1` | Not reached: Chrome shows that the connection was refused. |

`apps.redir` gives the page the same server as `http://127.0.0.1:8787/`, where a page is in a secure context. [samples/redir/](../packages/build/samples/redir/) sets it up:

```ts
export default defineConfig({
    output: {
        dir: "docker/wayuse",
    },
    apps: {
        chrome: {},
        redir: {ports: {8787: "host.docker.internal:8787"}},
    },
})
```

```sh
npx wayuse chrome open http://127.0.0.1:8787/ --detach --replace
```

redir looks the name up when it starts. Without `--add-host`, it ends at once and the supervisor keeps starting it again. The redirs of the other ports stay.

`docker run --network host` is another way: the container then shares the host's network, `127.0.0.1` included.
Its [own ports](#docker-run) are then the host's as well: 9580 on every address of the host, and the others on 127.0.0.1.

```sh
docker run --rm --shm-size 400m --network host -e WAYUSE_JWT_PUBLIC_KEY my-wayuse
npx wayuse chrome open http://127.0.0.1:8787/ --detach --replace
```
