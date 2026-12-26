# Quickstart

Run Chrome in Docker, capture a screenshot from the CLI and control the same screen from your browser.

Install [Node.js](https://nodejs.org/) 22.18 or later and [Docker with Compose](https://docs.docker.com/get-started/get-docker/).

## A PROJECT

```sh
mkdir my-wayuse && cd my-wayuse
npm init -y
npm pkg set type=module              # load wayuse.config.ts as an ES module
npm install -D wayuse @wayuse/build  # install the CLI and image builder

# Copy the sample configuration and Compose file.
cp node_modules/@wayuse/build/samples/quickstart/wayuse.config.ts .
cp node_modules/@wayuse/build/samples/quickstart/docker-compose.yml .
```

Every command below runs from that directory.

## A KEY AND A TOKEN

Keep the Ed25519 private key on the host. The container uses only the public key to verify tokens.
Run these commands once. The JWT commands create new files and refuse to overwrite existing ones.
If `XDG_CONFIG_HOME` is an absolute path, use `$XDG_CONFIG_HOME/wayuse` instead of `~/.config/wayuse`.

```sh
mkdir -p -m 700 ~/.config/wayuse
npx wayuse jwt keygen -o ~/.config/wayuse/sign.env
npx wayuse --profile sign jwt public-key -o ~/.config/wayuse/server.env
npx wayuse --profile sign jwt sign --sub guest --format env -o ~/.config/wayuse/default.env
```

The `sign` profile holds the keys. The CLI reads the token from [the default profile](profiles.md#the-default).

## THE IMAGE AND THE CONTAINER

```sh
# writes docker/wayuse/Dockerfile, etc. from wayuse.config.ts
npx wayuse build

# builds the image and starts the container with the public key
docker compose --env-file ~/.config/wayuse/server.env up -d --build
```

The first Docker build installs Chrome, sway and wayvnc. The [sample](../packages/build/samples/quickstart/wayuse.config.ts) also enables Bash in the console.
Pass `--env-file ~/.config/wayuse/server.env` on every `docker compose up` so the server can verify tokens.

## THE COMMANDS

```sh
docker compose exec wayuse whoami                   # through Docker
npx wayuse exec whoami                              # through the API with your token
npx wayuse chrome open https://example.com/ --wait load
npx wayuse chrome eval 'document.title'             # evaluate JavaScript
npx wayuse slot capture -o screen.png               # capture the screen
npx wayuse status                                   # host load and memory
npx wayuse run                                      # list named commands
npx wayuse run bash                                 # type exit to leave
```

[The terminal](terminal.md) shows how to add your own commands.

## THE CONSOLE

```sh
# a link that signs a browser in, with the token in its fragment
npx wayuse --profile sign jwt sign --sub guest --format url
```

Open the printed link in your browser. Choose Screen Monitor and click a screenshot to control the screen, or choose Bash shell under Terminal.
The browser saves the token, so you can return to [the console](console.md) at `http://127.0.0.1:9580/`.

## STOPPING

```sh
docker compose down     # keep the image and home volume
```

To also delete the [home volume](container.md#home-volume) and its Chrome profile, use this command instead.

```sh
docker compose down -v
```

## WHERE TO GO NEXT

- [Customize the image](configuration.md) and [rebuild the container](#the-image-and-the-container).
- [Switch servers](profiles.md) or [issue more tokens](tokens.md).
- Explore the [CLI and JavaScript client](../packages/wayuse/README.md) and the [server API](../packages/server/README.md#api).
