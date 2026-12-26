// The start scripts that take values of the configuration. The other scripts are copied from assets/ as they are.

import type {WayuseClient} from "wayuse"
import {generatedBy} from "./generated.ts"
import {shellDefaultsOf} from "./shell-env.ts"
import {SWAY_CONFIG} from "./sway-config.ts"

type Resolved = WayuseClient.Config

// The line after the shebang, as in the other files the build generates.
export const headerOf = (config: Resolved): string =>
    `# ${generatedBy(config)}`

// sway and wayvnc take the same number, which the container may be given.
const outputsOf = (config: Resolved): string =>
    "# screen.outputs of the configuration. One given to the container wins.\n" + shellDefaultsOf({WAYUSE_SCREEN_OUTPUTS: String(config.screen.outputs)})

/**
 * /opt/wayuse/service.d/sway-start.sh
 */
export const swayStartOf = (config: Resolved): string => `
#!/bin/bash
${headerOf(config)}
# Starts sway with one headless output per screen: HEADLESS-1 and up.
set -eu

${outputsOf(config)}
export WLR_BACKENDS=headless WLR_RENDERER=pixman WLR_LIBINPUT_NO_DEVICES=1
export WLR_HEADLESS_OUTPUTS=$WAYUSE_SCREEN_OUTPUTS

# sway names its own socket: a name set beforehand would read as a compositor to connect to.
unset WAYLAND_DISPLAY

# sway takes the path in SWAYSOCK only while nothing is there.
rm -f "$SWAYSOCK"

exec sway -c ${SWAY_CONFIG}
`.trimStart()

/**
 * /opt/wayuse/service.d/wayvnc-start.sh
 */
export const wayvncStartOf = (config: Resolved): string => `
#!/bin/bash
${headerOf(config)}
# Starts one wayvnc per output: HEADLESS-n listens on 127.0.0.1:590n.
set -eu

${outputsOf(config)}
screens=()
for n in $(seq "$WAYUSE_SCREEN_OUTPUTS"); do
    screens+=("/opt/wayuse/bin/wayvnc-one.sh $n")
done

# A wayvnc that ends is started again alone, and the other screens stay connected.
exec /opt/wayuse/bin/supervise.sh "\${screens[@]}"
`.trimStart()

/** /opt/wayuse/prestart.d/ssh-host-key.sh */
export const sshHostKeyOf = (config: Resolved): string => `
#!/bin/bash
${headerOf(config)}
set -eu
umask 077

dir="$HOME/.config/wayuse/ssh"
mkdir -p "$dir"
key="$dir/ssh_host_ed25519_key"

# Two containers may start with the same home volume.
exec 9<"$dir"
flock 9
if [ ! -f "$key" ]; then
    ssh-keygen -q -t ed25519 -N '' -f "$key"
fi
`.trimStart()
