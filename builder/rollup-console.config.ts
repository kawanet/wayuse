import json from "@rollup/plugin-json"
import sucrase from "@rollup/plugin-sucrase"
import type {RollupOptions} from "rollup"
import {showFiles} from "./show-files.ts"

const rollupConfig: RollupOptions = {
    // One script per page of the console. What they share goes into a chunk beside them.
    input: {
        login: "../src/console/login.ts",
        monitor: "../src/console/monitor.ts",
        clipboard: "../src/console/clipboard.ts",
        api: "../src/console/api.ts",
        vnc: "../src/console/vnc.ts",
        terminal: "../src/console/terminal.ts",
        opencode: "../src/console/opencode.ts",
        vscode: "../src/console/vscode.ts",
    },

    // Bare specifiers stay external; only relative paths are bundled.
    external: [/^[^.\/]/],

    output: {
        dir: "../packages/build/dist/console",
        format: "esm",
        entryFileNames: "[name].js",
        chunkFileNames: "[name].js",

        // Neither is bundled here. @wayuse/build puts them beside these scripts when it writes the build directory.
        paths: {
            "@novnc/novnc": "../vendor/novnc.js",
            "html-ele": "../vendor/html-ele.js",
            "@xterm/xterm": "../vendor/xterm.js",
            "@xterm/addon-fit": "../vendor/xterm-addon-fit.js",
        },
    },

    plugins: [
        json(),

        sucrase({
            disableESTransforms: true,
            exclude: ["node_modules/**"],
            transforms: ["typescript"],
        }),

        // The browser gets nothing of Node: only src/console/ and the client both sides share.
        showFiles({deny: /^src\/(build|server|client|utils|jwt|test-utils)\/|\.test\./, hide: /^src\/console\//}),
    ],
}

export default rollupConfig
