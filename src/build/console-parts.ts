// The files of the console that an image has only with their feature, by their path under console/.

import type {WayuseClient} from "wayuse"
import {hasApiTools, hasOpencode, hasRun, hasVscode} from "../config/features.ts"

type Resolved = WayuseClient.Config

// The pages of both applications load it.
const hasAppEntry = (config: Resolved): boolean => hasOpencode(config) || hasVscode(config)

// A directory stands for every file below it.
export const PARTS: Record<string, (config: Resolved) => boolean> = {
    "api": hasApiTools,
    "js/api.js": hasApiTools,
    "terminal": hasRun,
    "js/terminal.js": hasRun,
    "css/terminal.css": hasRun,
    "vendor/xterm.js": hasRun,
    "vendor/xterm-addon-fit.js": hasRun,
    "vendor/xterm.css": hasRun,
    "opencode": hasOpencode,
    "js/opencode.js": hasOpencode,
    "vscode": hasVscode,
    "js/vscode.js": hasVscode,
    "js/app-entry.js": hasAppEntry,
}

/**
 * Whether the image has the file or the directory of the console. One that is not listed is in every image.
 */
export const hasPart = (config: Resolved, path: string): boolean =>
    Object.entries(PARTS).every(([part, test]) => (path !== part && !path.startsWith(`${part}/`)) || test(config))
