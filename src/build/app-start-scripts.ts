// The start scripts of the apps, each written only for an image that has its app.

import type {WayuseClient} from "wayuse"
import {quote, shellDefaultsOf} from "./shell-env.ts"
import {headerOf} from "./start-scripts.ts"

type Resolved = WayuseClient.Config

// Set by chrome-start.sh itself, ahead of apps.chrome.env.
export const CHROME_START_ENV: Record<string, string> = {DBUS_SESSION_BUS_ADDRESS: "unix:path=$XDG_RUNTIME_DIR/bus"}

const exportsOf = (env: Record<string, string>): string => Object.entries(env).map(([name, value]) => `export ${name}="${value}"\n`).join("")

/**
 * /opt/wayuse/service.d/chrome-start.sh, for an image with Chrome.
 */
export const chromeStartOf = (config: Resolved): string => {
    // Without one, the last line is left blank, which ends the command as well.
    const userAgent = config.apps.chrome?.userAgent == null ? "" : `--user-agent=${quote(config.apps.chrome.userAgent)}`

    return `
#!/bin/bash
${headerOf(config)}
# Starts Chrome on the sway session, with no window until a client opens one.
set -eu

profile=$HOME/.config/chrome

# Chrome alone does not look for the session bus in $XDG_RUNTIME_DIR by itself.
${exportsOf(CHROME_START_ENV)}
until [ -S "$XDG_RUNTIME_DIR/$WAYLAND_DISPLAY" ]; do sleep 0.2; done

# A lock left by a killed Chrome would refuse this start.
rm -f "$profile"/Singleton*

# The variables of apps.chrome.env reach this process alone. One given to the container wins.
${shellDefaultsOf(config.apps.chrome?.env ?? {})}
# --no-startup-window keeps Chrome running after its last window closes.
# Docker gives a container neither the namespaces of the sandbox nor a large /dev/shm. --no-sandbox and --disable-dev-shm-usage do without them.
# The container has no GPU. Chrome 137 and up draws no WebGL in software unless it is let to, and ANGLE is told which driver to draw it with.
# Compositing stays off that driver: through SwiftShader, Chrome redraws the whole page each frame, and a video alone then costs twenty times the CPU.
exec google-chrome \\
    --ozone-platform=wayland \\
    --enable-unsafe-swiftshader \\
    --use-angle=swiftshader \\
    --disable-gpu-compositing \\
    --password-store=basic \\
    --no-first-run \\
    --no-default-browser-check \\
    --remote-debugging-port=9222 \\
    --user-data-dir="$profile" \\
    --profile-directory=Default \\
    --no-startup-window \\
    --no-sandbox \\
    --disable-dev-shm-usage \\
    ${userAgent}
`.trimStart()
}

/**
 * /opt/wayuse/service.d/opencode-start.sh, for an image with opencode.
 */
export const opencodeStartOf = (config: Resolved): string => `
#!/bin/bash
${headerOf(config)}
# Starts opencode on a port of its own. Its first start installs it in the home volume, where \`opencode upgrade\` can replace it.
set -euo pipefail

opencode=$HOME/.opencode/bin/opencode
[ -x "$opencode" ] || curl -fsSL https://opencode.ai/v2/install | bash

# Kept while the container runs, so that browsers stay paired after opencode is started again.
password=$XDG_RUNTIME_DIR/opencode-password
[ -s "$password" ] || (umask 077; head -c 32 /dev/urandom | base64 -w0 > "$password")
OPENCODE_PASSWORD=$(< "$password")
export OPENCODE_PASSWORD

# Its warnings and errors go to the log of the container, with those of the other services.
exec "$opencode" serve --hostname 127.0.0.1 --port 4096 --print-logs --log-level warn
`.trimStart()

/**
 * /opt/wayuse/service.d/vscode-start.sh, for an image with VS Code.
 */
export const vscodeStartOf = (config: Resolved): string => `
#!/bin/bash
${headerOf(config)}
# Starts VS Code for the web on a port of its own.
set -euo pipefail

# Kept while the container runs, so that browsers stay signed in after VS Code is started again.
token=$XDG_RUNTIME_DIR/vscode-token
[ -s "$token" ] || (umask 077; head -c 32 /dev/urandom | base64 -w0 | tr +/ -_ | tr -d = > "$token")

# The server prints its URL with the token, which is kept out of the log of the container.
exec /opt/vscode-server/bin/code-server \\
    --host 127.0.0.1 \\
    --port 8000 \\
    --connection-token-file "$token" \\
    --accept-server-license-terms \\
    --default-folder "$PWD" \\
    --log warn \\
    > >(grep --line-buffered -v "tkn=")
`.trimStart()

const redirsOf = (config: Resolved): string => {
    const lines = Object.entries(config.apps.redir?.ports ?? {}).map(([port, target]) => `    "redir -n :${port} ${target}"`)
    return lines.join(" \\\n")
}

/**
 * /opt/wayuse/service.d/redir-start.sh, for an image with redir.
 */
export const redirStartOf = (config: Resolved): string => `
#!/bin/bash
${headerOf(config)}
# Starts one redir per port of apps.redir.ports. It listens on the port, and forwards to the address beside it.
set -eu

# A redir that ends is started again alone, and the other ports stay open. Without -n, a redir would look ended at once.
exec /opt/wayuse/bin/supervise.sh \\
${redirsOf(config)}
`.trimStart()
