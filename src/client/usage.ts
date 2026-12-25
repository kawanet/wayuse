// The text wayuse prints for --help, and for arguments it cannot read. The build writes it into the README.

import {DEFAULT_AUDIENCE} from "../jwt/jwt-format.ts"
import {DEFAULT_URL} from "./cli-api.ts"

export const CLIENT_USAGE = `
Usage: wayuse <command> [options]
       wayuse --profile <name> <command> [options]

Container:
  build [options]                 generate Docker build files with @wayuse/build
  help [build]                    show this help or the build options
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
  slot vnc [--slot <slot>]        print the VNC WebSocket URL and ticket subprotocols
  clipboard get [--format text|json]
                                  read clipboard text
  clipboard set                   copy text from stdin to the clipboard

Chrome:
  chrome list                     list tabs
  chrome open <url> [--slot <slot>] [--size <width>x<height>] [--context temporary]
                    [--new-window] [--wait <event>]
                                  open the URL full screen, replacing all windows on the slot
                                  --new-window keeps existing windows and applies --size to the new one
  chrome show [--tab <id>] [--wait <event>]
                                  show tab details
  chrome close [--tab <id>]       close a tab
  chrome capture [--tab <id>] [-o <file>] [--wait <event>]
                                  capture the page as JPEG
  chrome html [--tab <id>] [-o <file>] [--wait <event>]
                                  export the page DOM as simplified HTML
  chrome click <x> <y> [--tab <id>] [--button <button>] [--wait <event>]
                                  click at page capture coordinates
  chrome eval <expression> [--tab <id>] [--format json|text] [--wait <event>]
                                  evaluate JavaScript, or use - to read it from stdin
  --slot defaults to the first screen. Omit --tab when only one tab is open.
  --wait accepts a CDP event such as load or networkAlmostIdle.
  For open, click and eval, it waits for the resulting navigation.

Terminal:
  exec [-t] [-w <dir>] <command> [<arg>...]
                                  run a command and return its exit code
  -t, --tty                       allocate a terminal
  -w, --workdir <dir>             set the working directory (absolute container path)
  run [<name>]                    list named commands or start one in a terminal
  ssh-key add <file>              add an SSH public key file to the container
  ssh-proxy                       connect OpenSSH to the container as a ProxyCommand

Tokens:
  jwt keygen [--format env|json] [-o <file>]
                                  generate an Ed25519 key pair
  jwt public-key [--format env|text|json] [-o <file>]
                                  derive the public key from WAYUSE_JWT_PRIVATE_KEY
  jwt sign --sub <subject> [--aud <audience>] [--claim <name>[=<value>]]...
           [--format text|env|url|json] [-o <file>]
                                  sign a JWT (default audience: ${DEFAULT_AUDIENCE})
                                  use --format url for a console sign-in link

Options:
  -o, --output <file>             write to a file or use - for stdout (default)
                                  JWT commands require a new file
  --profile <name>                load ~/.config/wayuse/<name>.env before the command
  --env-file <file>               load variables from a file after the command
  --format <format>               the first format listed for each command is the default
  -v, --version                   show the client version
  -h, --help                      show this help

Environment (client commands read default.env if no profile or file is given):
  WAYUSE_URL                      server URL (default: ${DEFAULT_URL})
  WAYUSE_JWT                      token for server requests
  WAYUSE_JWT_PRIVATE_KEY          private key for jwt sign and jwt public-key
`.trimStart()
