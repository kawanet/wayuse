import type {WayuseClient} from "wayuse"
import {CASCADE_COUNT, CASCADE_STEP} from "../screen/cascade.ts"
import {MAX_OUTPUTS} from "../screen/outputs.ts"
import {generatedBy} from "./generated.ts"

type Resolved = WayuseClient.Config

// Where the image has the sway configuration, which the sway service gives to sway.
export const SWAY_CONFIG = "/opt/wayuse/config/sway.conf"

// Beyond the farthest step of a window, for its shadow.
const SHADOW = 32

// Room for a window of the widest screen at its farthest step, so it would not show on the next output.
const pitchOf = (maxWidth: number): number => Math.ceil((maxWidth + CASCADE_STEP * CASCADE_COUNT + SHADOW) / 64) * 64

/**
 * The sway configuration: the outputs side by side, every window floating.
 */
export const swayConfigOf = (config: Resolved): string => {
    const {width, height, maxWidth} = config.screen

    const pitch = pitchOf(maxWidth)
    // A line for every output a container may have: one for an output that does not exist is ignored.
    const positions = Array.from({length: MAX_OUTPUTS}, (_, i) => `output HEADLESS-${i + 1} position ${i * pitch} 0`)

    return `
# ${generatedBy(config)}

output * resolution ${width}x${height}
${positions.join("\n")}

# The image has no Xwayland, which sway would look for at every start.
xwayland disable

# A title bar to move a window by, for one that draws none of its own.
default_border normal

# A tiled window would split the output and shrink the others.
for_window [all] floating enable

# A window may be larger than its output, to capture a page at the size asked for.
floating_maximum_size -1 x -1
`.trimStart()
}
