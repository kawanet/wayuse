# wayuse

[![npm version](https://img.shields.io/npm/v/wayuse)](https://www.npmjs.com/package/wayuse)

Control Chrome, capture screens and run commands in a wayuse container from the CLI or JavaScript.

Follow the [Quickstart](https://github.com/kawanet/wayuse/blob/main/docs/quickstart.md) to start a container and set up your first connection.

## SYNOPSIS

```sh
# ~/.config/wayuse/default.env
WAYUSE_URL=http://127.0.0.1:9580/           # where @wayuse/server is reached
WAYUSE_JWT=...                              # see TOKENS below
```

```sh
npx wayuse chrome open https://example.com/ --wait load
npx wayuse slot capture -o screen.png       # a PNG of the screen
npx wayuse chrome eval 'document.title'     # run JavaScript in the page
npx wayuse chrome eval - < script.js        # a longer one, from a file
npx wayuse chrome capture -o page.jpg       # a JPEG of the page alone
npx wayuse slot list                        # every screen, as JSON
npx wayuse exec ps aux                      # run a command in the container
echo uptime | npx wayuse exec sh            # with its STDIN from a pipe or a file
npx wayuse exec -t top                      # in a terminal, as docker exec -it does
npx wayuse run                              # list the named commands in the image
npx wayuse run bash                         # open Bash in the sample image
npx wayuse ssh wayuse@127.0.0.1             # open a login shell over SSH
```

Enable `terminal.exec`, `terminal.run` and `terminal.ssh` independently in [the image configuration](https://github.com/kawanet/wayuse/blob/main/docs/configuration.md#the-items).
[The terminal](https://github.com/kawanet/wayuse/blob/main/docs/terminal.md) shows how to name commands, pass input and connect over SSH.

A server on the host, such as `wrangler dev`, is opened as `http://host.docker.internal:<port>/`.
The container and the server each need a setting for that: see [docs/container.md](https://github.com/kawanet/wayuse/blob/main/docs/container.md#a-server-on-the-host).

Use the same API from Node.js or a browser. This Node.js example reads the token from the environment.

```ts
import {createClient} from "wayuse"

const client = createClient({url: "http://127.0.0.1:9580/", token: process.env.WAYUSE_JWT})
const tab = await client.openChromeTab({url: "https://example.com/", wait: "load"})
const {value} = await client.evaluateChromeTab(tab.id, "document.title")
const png = await client.captureSlot("HEADLESS-1")
```

## COMMAND

```
Usage: wayuse <command> [options]
       wayuse [--profile <name>] [--env-file <file>] <command> [options]

Container:
  build [options]                 generate Docker build files with @wayuse/build
  help                            show this help
  config                          show the server configuration
  status                          show host load and memory
  auth me                         show the current token's claims
  auth ticket                     issue a one-time WebSocket ticket

Screens and clipboard:
  slot list                       list screens
  slot show [--slot <slot>]       show one screen and its windows
  slot capture [--slot <slot>] [-o <file>]
                                  capture the screen as PNG
  slot clear [--slot <slot>]      close all windows on the screen
  slot click <x> <y> [--slot <slot>] [--button <button>]
                                  click at screen coordinates
  slot key <keys> [--slot <slot>] send keys, e.g. "ctrl+l .. ctrl+v .. Return"
  slot resize <width>x<height> [--slot <slot>]
                                  change the size of the screen
  slot vnc [--slot <slot>]        print the VNC WebSocket URL and ticket subprotocols
  --slot defaults to the first screen.
  clipboard get [--format text|json]
                                  read clipboard text
  clipboard set                   copy text from stdin to the clipboard

Chrome:
  chrome list                     list tabs
  chrome open <url> [--slot <slot>] [--context temporary] [--wait <event|msec>]...
                                  open the URL full screen, replacing all windows on the slot
  chrome open <url> --new-window [--slot <slot>] [--size <width>x<height>]
                    [--context temporary] [--wait <event|msec>]...
                                  open the URL in a new window, keeping existing windows
                                  --size is that of the page, without the tabs and address bar
                                  without it, the window fills an empty screen
  chrome open <url> --hold-window [--tab <@name>] [--device <name>] [--max-time <msec>]
                    [--slot <slot>] [--size <width>x<height>] [--context temporary]
                    [--wait <event|msec>]...
                                  open a new window, print its tab and keep running
                                  the window closes as the command ends, at --max-time at the latest
                                  --tab and --device are those of the tab until then
                                  --device is one of apps.chrome.devices, and gives its size too
  chrome show [--tab <id>] [--wait <event|msec>]...
                                  show tab details
  chrome close [--tab <id>]       close a tab
  chrome capture [--tab <id>] [-o <file>] [--height <height>] [--wait <event|msec>]...
                                  capture the page as JPEG
                                  --height takes the page from where it is scrolled to
                                  it may be a range to fit the page, e.g. 960-4000
  chrome capture --selector <selector> [--tab <id>] [-o <file>]
                 [--wait <event|msec>]...
                                  capture the first element that matches
  chrome html [--selector <selector>] [--tab <id>] [-o <file>] [--wait <event|msec>]...
                                  export the page DOM as simplified HTML
                                  --selector takes the first element that matches
  chrome click <x> <y> [--tab <id>] [--button <button>] [--wait <event|msec>]...
                                  click at CSS pixels, as getBoundingClientRect() has them
  chrome click --selector <selector> [--tab <id>] [--button <button>]
               [--wait <event|msec>]...
                                  click at the center of the first element that matches
  chrome eval <expression> [--tab <id>] [--format json|text] [--wait <event|msec>]...
                                  evaluate JavaScript, or use - to read it from stdin
  chrome cookie list [--tab <id>] list the cookies of the page, without their values
  chrome cookie get <name> [--tab <id>] [--format text|json]
                                  print the value of a cookie
  chrome cookie delete <name> [--tab <id>]
                                  delete a cookie of the page
  chrome cookie clear [--tab <id>]
                                  delete every cookie of the page
  chrome inspect [--tab <id>] [--max-time <msec>] [--max-count <n>] [--url <pattern>]...
                 [--query <name>]... [--header <name>]... [--req <type>]... [--res <type>]...
                 [-o <dir>]
                                  print the requests of the page and their responses as they come
                                  ends after --max-time, by default 10000, or after --max-count responses
                                  --url chooses the requests, --query and --header what to show of them
                                  --url leaves out the query, unless it has a ?, e.g. --url '*/search?*q=*'
                                  --req and --res show the bodies of a Content-Type
                                  each takes * as a wildcard, e.g. --url '*/api/*' --res '*'
                                  -o saves the bodies in a directory, and prints their names instead
  --slot defaults to the first screen. Omit --tab when only one tab is open.
  --tab takes the id of a tab, or the name that --hold-window gives it, e.g. @phone.
  --wait accepts a CDP event such as load or networkAlmostIdle, or milliseconds.
  Repeat it to wait for the first of them, e.g. --wait networkAlmostIdle --wait 3000.
  For open, click and eval, the event is of the resulting navigation.

Terminal:
  exec [-t] [-w <dir>] <command> [<arg>...]
                                  run a command and return its exit code
  -t, --tty                       allocate a terminal
  -w, --workdir <dir>             set the working directory (absolute container path)
  run [<name>]                    list named commands or start one in a terminal
  ssh [<ssh option>...] [<user>@]<host> [<command>]
                                  connect over SSH, with any options of your ssh command
                                  -p defaults to 9580, and a port ending in 443 uses HTTPS
  ssh-key add <file>              add an SSH public key file to the container
  ssh-proxy                       connect OpenSSH to the container as a ProxyCommand

Tokens:
  jwt keygen [--format env|json] [-o <file>]
                                  generate an Ed25519 key pair
  jwt public-key [--format env|text|json] [-o <file>]
                                  derive the public key from WAYUSE_JWT_PRIVATE_KEY
  jwt sign --sub <subject> [--aud <audience>] [--claim <name>[=<value>]]...
           [--format text|env|url|json] [-o <file>]
                                  sign a JWT (default audience: wayuse)
                                  use --format url for a console sign-in link

Options:
  -o, --output <file>             write to a file or use - for stdout (default)
                                  JWT commands require a new file
  --profile <name>                load ~/.config/wayuse/<name>.env before the command
  --env-file <file>               load variables from a file before the command
  --format <format>               the first format listed for each command is the default
  -v, --version                   show the client version
  -h, --help                      show this help, or the help of the command before it

Environment (client commands read default.env if no profile or file is given):
  WAYUSE_URL                      server URL (default: http://127.0.0.1:9580/)
  WAYUSE_JWT                      token for server requests
  WAYUSE_JWT_PRIVATE_KEY          private key for jwt sign and jwt public-key
```

## EXIT STATUS

`wayuse` exits with `0` when the command succeeds.
It exits with `95` when it fails itself, such as for a wrong argument, a refused token or a server out of reach.
`exec` and `run <name>` return the exit code of the remote command.
A command of another package, such as `build`, exits with the code that package gives.

## TOKENS

@wayuse/server takes a JWT signed with Ed25519, and holds the public key alone.
The private key stays with whoever issues the tokens, outside the container.

```sh
mkdir -p -m 700 ~/.config/wayuse
npx wayuse jwt keygen -o ~/.config/wayuse/sign.env
npx wayuse --profile sign jwt public-key -o ~/.config/wayuse/server.env
npx wayuse --profile sign jwt sign --sub alice --format env -o ~/.config/wayuse/default.env
```

JWT commands refuse to overwrite files. Give the server only `server.env` and keep `sign.env` private.
The client reads `default.env` automatically. Use `wayuse --profile production status` to switch to `production.env`.

- [docs/tokens.md](https://github.com/kawanet/wayuse/blob/main/docs/tokens.md) has the claims of a token, and how the server checks it.
- [docs/profiles.md](https://github.com/kawanet/wayuse/blob/main/docs/profiles.md) has the files of `--profile`, and the one read by default.

To issue a token from JavaScript, generate a key pair and sign the claims.

```ts
import {generateKeyPair, signJwt} from "wayuse"

const {privateKey, publicKey} = generateKeyPair()
const jwt = signJwt({aud: "wayuse", sub: "alice"}, privateKey)
```

## SEE ALSO

- https://github.com/kawanet/wayuse
