/**
 * @example
 * cd ~/kawanet-bot/wayuse && npm run devcontainer-up
 */

import {defineConfig, type WayuseBuild} from "@wayuse/build"
import iphone15pro from "@wayuse/build/devices/iphone15pro.json" with {type: "json"}
import iphonese3 from "@wayuse/build/devices/iphonese3.json" with {type: "json"}
import mac from "@wayuse/build/devices/mac.json" with {type: "json"}
import pixel9a from "@wayuse/build/devices/pixel9a.json" with {type: "json"}
import windows from "@wayuse/build/devices/windows.json" with {type: "json"}
import pkg from "./package.json" with {type: "json"}

const ENABLE_CHROME = true
const ENABLE_DESKTOP = false
const ENABLE_FIREFOX = false
const ENABLE_OPENCODE = false
const ENABLE_VSCODE = false

export default defineConfig({
    output: {
        dir: ".devcontainer",
        runner: "devcontainer",
    },
    user: {
        name: "wayuse",
        sudo: true,
    },
    docker: {
        from: "node:26-trixie",
        env: {
            EDITOR: "vim",
            WAYUSE_JWT_PUBLIC_KEY: true,
            WAYUSE_SCREEN_OUTPUTS: true,
        },
        ports: [
            // wayuse
            "127.0.0.1:9580:9580",
            // CDP
            // "127.0.0.1:9222:19222",
        ],
        hostname: pkg.name,
        homeVolume: "wayuse_home_wayuse",
        workspaceFolder: "/workspaces/wayuse",
        volumes: [
            "./packages/server:/opt/wayuse/node_modules/@wayuse/server:ro",
            "./packages/wayuse:/opt/wayuse/node_modules/wayuse:ro",
        ],
    },
    node: {
        version: "none",
    },
    apps: {
        chrome: ENABLE_CHROME ? {
            channel: "stable",
            devices: {
                windows,
                mac,
                iphone15pro,
                iphonese3,
                pixel9a,
            } as Record<string, WayuseBuild.ChromeDeviceConfig>,
            env: {
                LANGUAGE: "en",
            },
            policies: {
                BrowserGuestModeEnabled: false,
                BrowserAddPersonEnabled: false,
            },
        } : undefined,
        desktop: ENABLE_DESKTOP ? {} : undefined,
        firefox: ENABLE_FIREFOX ? {
            policies: {
                DontCheckDefaultBrowser: true,
                SkipTermsOfUse: true,
                UserMessaging: {SkipOnboarding: true},
            },
        } : undefined,
        opencode: ENABLE_OPENCODE ? {} : undefined,
        redir: {
            ports: {
                // CDP
                // 19222: "127.0.0.1:9222",
            },
        },
        vscode: ENABLE_VSCODE ? {} : undefined,
    },
    timezone: "Asia/Tokyo",
    screen: {
        outputs: ENABLE_DESKTOP ? 2 : 1,
        width: 1280,
        height: 960,
    },
    packages: [
        "fonts-noto-core",
        "fonts-noto-cjk",
        "fonts-noto-color-emoji",
        // "fonts-morisawa-bizud-gothic",
        // "fonts-morisawa-bizud-mincho",
        "git",
        "make",
        "vim",
    ],
    terminal: {
        exec: {},
        run: {
            bash: {
                command: "/usr/bin/bash",
                description: "Bash shell",
            },
            claude: {
                command: "command -v claude || curl -fsSL https://claude.ai/install.sh | bash && exec claude",
                description: "Claude Code CLI",
            },
            codex: {
                command: "command -v codex || curl -fsSL https://chatgpt.com/codex/install.sh | CODEX_NON_INTERACTIVE=1 bash && exec codex --sandbox danger-full-access --ask-for-approval on-request",
                description: "Codex CLI",
            },
            antigravity: {
                command: "command -v agy || curl -fsSL https://antigravity.google/cli/install.sh | bash && exec agy",
                description: "Antigravity CLI",
            },
            grok: {
                command: "command -v grok || curl -fsSL https://grok.com/product/build/install.sh | bash && exec grok",
                description: "Grok CLI",
            },
            copilot: {
                command: "command -v copilot || curl -fsSL https://gh.io/copilot-install | bash && exec copilot",
                description: "Copilot CLI",
            },
        },
        ssh: {
            inheritContext: true,
        },
    },
    devcontainer: {
        initializeCommand: "docker run --rm --user \"$(id -u):$(id -g)\" -e HOME=/tmp -v \"${localWorkspaceFolder}:/w\" -w /w node:26-trixie sh -c 'SKIP_CLEAN=YES npm install && npx wayuse build'",
    },
})
