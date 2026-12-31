# The terminal

Enable `exec`, `run` and [SSH](#ssh) independently in [the configuration](configuration.md#the-items).
`exec` and `run` use tokens. SSH uses public keys.

## WAYUSE RUN

Choose a command by name from the same list you see in the [console](console.md).

```sh
npx wayuse run                 # list names and optional descriptions
npx wayuse run bash            # open Bash in the sample image
```

Run `wayuse run <name>` from a terminal. To add your own choices, set `terminal.run` in `wayuse.config.ts` and rebuild the image.

```ts
terminal: {
    run: {
        bash: {command: "/usr/bin/bash", description: "Open a Bash shell"},
        session: {command: "tmux attach || tmux", description: "Resume or start tmux"},
        info: {command: "uname -a | cut -d ' ' -f 1-3"},
    },
},
```

Use a simple absolute path to start a program directly. For pipelines, `||` and other shell syntax, write the command as you would in `/bin/sh`.
Make sure the image has the programs you name. For example, `session` needs the `tmux` package.

`wayuse config` lists names and descriptions only. The image contains the full command lines, so keep secrets out of them.
A shell such as Bash lets token holders run arbitrary commands even when `terminal.exec` is off.

## WAYUSE EXEC

Set `terminal: {exec: {}}` to let token holders run their own commands.

```sh
npx wayuse exec ps aux                      # run a command in the container
echo uptime | npx wayuse exec sh            # with its STDIN from a pipe or a file
npx wayuse exec -t top                      # in a terminal, as docker exec -it does
npx wayuse exec -w /tmp ls                  # in a directory, as docker exec -w does
```

`exec` passes its STDIN to the command, unless the STDIN is a terminal.
With `-w` or `--workdir`, it runs the command in that directory. It is an absolute path, as with docker.
With `-t` or `--tty`, it runs the command in a terminal, and passes the keys typed. Its STDIN has to be a terminal.
The terminal in the container takes the size of this one, and follows it when this one is resized.
Ctrl-C ends the command there, and not `wayuse` here.
It exits with the exit code of the command it runs.
When its output closes first, as in `| head -1`, it exits with `141` and hangs up on the command. That is the code of a command killed by `SIGPIPE`.

## THE COMMAND

`exec` and `run` inherit the server's environment and run as `user.name` (default `wayuse`).
They start in `/home/<user>`, or in the [workspace folder](container.md#workspace-folder) when the configuration gives one. `exec -w` specifies another directory.
Install tools in `~/.local/bin` to keep them on `PATH` in the [home volume](container.md#home-volume).

With `user.sudo: true`, commands can use passwordless sudo.

```sh
npx wayuse exec sudo apt-get update
```

A package that `apt-get` installs this way is in the container alone, and goes with it.
One to keep belongs in `packages` of the [configuration](configuration.md#the-items).

## SSH

Enable SSH in `wayuse.config.ts` and rebuild the image.

```ts
terminal: {
    ssh: {},
},
```

Add your SSH public key to the container. Replace `~/.ssh/id_ed25519.pub` with your public key file if it differs.

```sh
npx wayuse ssh-key add ~/.ssh/id_ed25519.pub
```

It shows the key it added. If the key is there already, it stops with an error.
This command sends your token over HTTP. Use it on the same machine, or over a connection you trust.

With `auth: false` there is no token. Add the key from the Compose project instead.

```sh
docker compose exec -T wayuse sh -c 'umask 077; mkdir -p ~/.ssh && cat >> ~/.ssh/authorized_keys' < ~/.ssh/id_ed25519.pub
```

Now connect. The user is `wayuse`, unless your configuration sets another `user.name`.

```sh
npx wayuse ssh wayuse@127.0.0.1             # open a shell in the container
npx wayuse ssh wayuse@127.0.0.1 whoami      # run one command
```

The shell starts in the home directory. Your SSH key lets you in, without a token.
SSH goes through the port wayuse already has, so there is no other port to publish.

`wayuse ssh` runs the `ssh` command of your Linux or macOS machine. Use its options as you usually do.
Without `-p`, it connects to port 9580. For a port that ends in `443`, it uses HTTPS.

```sh
npx wayuse ssh -p 8000 wayuse@192.168.0.100         # through http://192.168.0.100:8000/
npx wayuse ssh -p 8443 wayuse@wayuse.example.org    # through https://wayuse.example.org:8443/
```

Tip: `ssh` remembers a host key for each address. If you switch between containers at one address, name each with an option such as `-o HostKeyAlias=myproject`.

### Forward a port

Use wayuse on another machine as if it ran on yours. While this runs, open `http://localhost:19580/` in your browser.

```sh
npx wayuse ssh -N -L 19580:localhost:9580 wayuse@192.168.0.100    # your port 19580 leads to port 9580 of the container
```

The other way round, let the container use a web server on your machine. Chrome in the container opens it at `http://localhost:13000/`.

```sh
npx wayuse ssh -N -R 13000:localhost:3000 wayuse@192.168.0.100    # port 13000 of the container leads to your port 3000
```

Press Ctrl-C to stop.

### Use scp or an editor

Other programs that use SSH find the container by a name in `~/.ssh/config`.

```sshconfig
Host wayuse-dev
    HostName 127.0.0.1
    Port 9580
    User wayuse
    ProxyCommand env WAYUSE_URL=http://%h:%p/ npx wayuse ssh-proxy
```

```sh
scp report.pdf wayuse-dev:
```

For a container on another machine, change `HostName` and `Port`. For HTTPS, change `http` to `https`.

### Keys in the image

Put your public key in the image, and every container of it lets you in from the start.

```ts
import {defineConfig} from "@wayuse/build"
import fs from "node:fs"
import os from "node:os"

export default defineConfig({
    terminal: {
        ssh: {
            authorizedKeys: [fs.readFileSync(`${os.homedir()}/.ssh/id_ed25519.pub`, "utf8")],
        },
    },
})
```

Each item is the text of a public key file. The build writes the keys to `/opt/wayuse/config/authorized_keys` in the image.
To change the keys, edit the configuration and build again.
To add keys without a build, mount a file of them at `/etc/xdg/wayuse/ssh/authorized_keys`.
The keys you added with `ssh-key add` are not in this list. To remove one, edit `~/.ssh/authorized_keys` in the container.

### Environment variables and the directory

An SSH session does not have the environment variables of the container, and starts in the home directory.
Set `inheritContext` to give it the same variables and directory as `exec` and `run`.

```ts
terminal: {
    ssh: {inheritContext: true},
},
```

You can then start a GUI application over SSH, and it opens on the screen of the container.
Relative paths of `sftp` and `scp` start in that directory too. A `command=` in `authorized_keys` has no effect.

## THE CONSOLE

Choose a command under Terminal on the [console home](console.md) or in the header menu. It starts in a new tab.
A bookmark such as `/console/terminal/?run=bash` returns to the console home. Only a link from the same origin starts a command.
The terminal resizes with the window. Click the exit message to return to the console home.

## PROTOCOL

Connect to `ws://<host>/exec` for a direct command or `ws://<host>/run` for a named command. A disabled endpoint returns 404.
`wayuse exec` and `wayuse run` send a Bearer token. The browser terminal uses a [one-time ticket](tokens.md#the-server).

On `/run`, send a name from `terminal.run` and the terminal size in the first text message.
The server closes with 1008 for an unknown name, a missing or invalid size, or a request that also gives `command` or `cwd`.

```json
{"run": "bash", "tty": {"cols": 80, "rows": 24}}
```

On `/exec`, send a program and its arguments in the first text message. The server passes them as they are without a shell.

```json
{"command": ["ls", "-l", "/tmp"]}
```

A first message with `cwd` runs the command in that directory. The server closes the WebSocket with 1008 for one that is not an absolute path:

```json
{"command": ["ls", "-l"], "cwd": "/tmp"}
```

The server then sends what the command writes, in binary messages. The first byte of each is the channel: `1` for STDOUT and `2` for STDERR.
The last message tells how it ended, as text. The server closes the WebSocket after it.

```json
{"code": 0}
{"code": 143, "signal": "SIGTERM"}
{"code": 127, "message": "nosuch: command not found"}
{"code": 126, "message": "/nosuch: no such directory"}
```

A signal ends a command with 128 and its number, as a shell says it. When the client leaves, the command and what it has started are sent `SIGHUP`, and its pipes are closed.

The client sends the STDIN of the command in binary messages, on channel `0`. A text message ends it:

```json
{"eof": true}
```

A client with no STDIN to send sends it at once. Until then, a command that reads its STDIN waits for more.

A client that cannot write the output out as fast as it comes asks for a pause, as text. The server then holds the output back. The command waits at a write when its pipe is full. Another message lets it go on:

```json
{"pause": true}
{"pause": false}
```

The server asks the client the same, while the command is slow to read its STDIN.
Each side ignores any other message after the first.

The server pings the WebSocket every 30 seconds, so that a load balancer in front of it does not close an idle one.
A WebSocket answers with a pong by itself. The server closes one that has not answered by the next ping.

### TTY

A first message with `tty` runs the command in a terminal of that size:

```json
{"command": ["top"], "tty": {"cols": 80, "rows": 24}}
```

The terminal is the STDIN, STDOUT and STDERR of the command, and its `TERM` is `xterm-256color`. The output comes on channel `1` alone.
The client sends the keys on channel `0`, and the terminal echoes them. A terminal has no end of its STDIN, so the server ignores `{"eof": true}`.
When the size of the terminal changes, the client sends the new one:

```json
{"tty": {"cols": 120, "rows": 40}}
```

A size is from 1 to 65535. The server closes the WebSocket with 1008 for a first message with any other, and ignores a later message with one.
The client asks for a pause of the output as it does with pipes. The server does not ask for a pause of the keys.
When the client leaves, the server closes the terminal, and the system hangs up on what runs in it.

## LIMITS

A command run with pipes cannot open its STDIN, STDOUT or STDERR again by a path, such as `/dev/stderr`. It fails with `ENXIO`.
The server gives the command a socket for each, and Linux opens no socket by a path.
`echo hi >&2` writes to the same STDERR without opening it, and works.
Docker gives a FIFO for each, and `echo hi > /dev/stderr` works there.
