// The texts wayuse prints for --help. The build writes the one of all commands into the README.

import {DEFAULT_AUDIENCE} from "../jwt/jwt-format.ts"
import {DEFAULT_URL} from "./cli-api.ts"

// The lines of each command, for its own --help and for the usage of all.
const COMMANDS = {
    config: {
        args: "[options]",
        lines: `
  config                          show the server configuration
`,
    },
    status: {
        args: "[options]",
        lines: `
  status                          show host load and memory
`,
    },
    auth: {
        args: "<command> [options]",
        lines: `
  auth me                         show the current token's claims
  auth ticket                     issue a one-time WebSocket ticket
`,
    },
    slot: {
        args: "<command> [options]",
        lines: `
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
`,
    },
    clipboard: {
        args: "<command> [options]",
        lines: `
  clipboard get [--format text|json]
                                  read clipboard text
  clipboard set                   copy text from stdin to the clipboard
`,
    },
    chrome: {
        args: "<command> [options]",
        lines: `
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
`,
    },
    exec: {
        args: "[options] <command> [<arg>...]",
        lines: `
  exec [-t] [-w <dir>] <command> [<arg>...]
                                  run a command and return its exit code
  -t, --tty                       allocate a terminal
  -w, --workdir <dir>             set the working directory (absolute container path)
`,
    },
    run: {
        args: "[options] [<name>]",
        lines: `
  run [<name>]                    list named commands or start one in a terminal
`,
    },
    ssh: {
        args: "[<ssh option>...] [<user>@]<host> [<command>]",
        lines: `
  ssh [<ssh option>...] [<user>@]<host> [<command>]
                                  connect over SSH, with any options of your ssh command
                                  -p defaults to 9580, and a port ending in 443 uses HTTPS
`,
    },
    "ssh-key": {
        args: "<command> [options]",
        lines: `
  ssh-key add <file>              add an SSH public key file to the container
`,
    },
    "ssh-proxy": {
        args: "[options]",
        lines: `
  ssh-proxy                       connect OpenSSH to the container as a ProxyCommand
`,
    },
    jwt: {
        args: "<command> [options]",
        lines: `
  jwt keygen [--format env|json] [-o <file>]
                                  generate an Ed25519 key pair
  jwt public-key [--format env|text|json] [-o <file>]
                                  derive the public key from WAYUSE_JWT_PRIVATE_KEY
  jwt sign --sub <subject> [--aud <audience>] [--claim <name>[=<value>]]...
           [--format text|env|url|json] [-o <file>]
                                  sign a JWT (default audience: ${DEFAULT_AUDIENCE})
                                  use --format url for a console sign-in link
`,
    },
}

export type Command = keyof typeof COMMANDS

export const isCommand = (name: string | undefined): name is Command => name != null && Object.hasOwn(COMMANDS, name)

/** The help of one command. */
export const usageOf = (command: Command): string => `
Usage: wayuse ${command} ${COMMANDS[command].args}

${linesOf(command)}
Run "wayuse --help" for the options and variables that commands share.
`.trimStart()

const linesOf = (...names: Command[]) => names.map(name => COMMANDS[name].lines.slice(1)).join("")

export const CLIENT_USAGE = `
Usage: wayuse <command> [options]
       wayuse [--profile <name>] [--env-file <file>] <command> [options]

Container:
  build [options]                 generate Docker build files with @wayuse/build
  help                            show this help
${linesOf("config", "status", "auth")}
Screens and clipboard:
${linesOf("slot", "clipboard")}
Chrome:
${linesOf("chrome")}
Terminal:
${linesOf("exec", "run", "ssh", "ssh-key", "ssh-proxy")}
Tokens:
${linesOf("jwt")}
Options:
  -o, --output <file>             write to a file or use - for stdout (default)
                                  JWT commands require a new file
  --profile <name>                load ~/.config/wayuse/<name>.env before the command
  --env-file <file>               load variables from a file before the command
  --format <format>               the first format listed for each command is the default
  -v, --version                   show the client version
  -h, --help                      show this help, or the help of the command before it

Environment (client commands read default.env if no profile or file is given):
  WAYUSE_URL                      server URL (default: ${DEFAULT_URL})
  WAYUSE_JWT                      token for server requests
  WAYUSE_JWT_PRIVATE_KEY          private key for jwt sign and jwt public-key
`.trimStart()
