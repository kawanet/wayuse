import {defineConfig} from "@wayuse/build"
import pkg from "./package.json" with {type: "json"}

/**
 * @example
 * cd ~/kawanet-bot/wayuse
 * SKIP_CLEAN=YES npm i && npx wayuse build && node --env-file ~/.config/wayuse/server.env ~/.n/bin/npx @devcontainers/cli up --remove-existing-container
 */

export default defineConfig({
    output: {
        dir: ".devcontainer",
        runner: "devcontainer",
    },
    user: {
        name: "wayuse",
    },
    docker: {
        from: "node:26-trixie",
        env: {
            EDITOR: "vim",
        },
        ports: [
            "0.0.0.0:9580:9580",
        ],
        hostname: pkg.name,
        homeVolume: "wayuse_home_wayuse",
        volumes: [
            "./packages/server:/opt/wayuse/node_modules/@wayuse/server:ro",
            "./packages/wayuse:/opt/wayuse/node_modules/wayuse:ro",
        ],
    },
    node: {
        version: "none",
    },
    apps: {
        chrome: {
            channel: "stable",
            env: {
                LANGUAGE: "en",
            },
            policies: {
                BrowserGuestModeEnabled: false,
                BrowserAddPersonEnabled: false,
            },
        },
        opencode: {},
    },
    timezone: "Asia/Tokyo",
    screen: {
        outputs: 1,
        width: 1280,
        height: 960,
    },
    packages: [
        "fonts-noto-core",
        "fonts-noto-cjk",
        "fonts-noto-color-emoji",
        "fonts-morisawa-bizud-gothic",
        "fonts-morisawa-bizud-mincho",
        "git",
        "make",
        "vim",
    ],
    terminal: {
        sudo: true,
        run: {
            bash: {
                command: "/usr/bin/bash",
                description: "Bash shell",
            },
            claude: {
                command: "command -v claude || curl -fsSL https://claude.ai/install.sh | bash && cd \"${PROJECT_ROOT:-.}\" && exec claude",
                description: "Claude Code CLI",
            },
            codex: {
                command: "command -v codex || curl -fsSL https://chatgpt.com/codex/install.sh | CODEX_NON_INTERACTIVE=1 bash && cd \"${PROJECT_ROOT:-.}\" && exec codex --sandbox danger-full-access --ask-for-approval on-request",
                description: "Codex CLI",
            },
            antigravity: {
                command: "command -v agy || curl -fsSL https://antigravity.google/cli/install.sh | bash && cd \"${PROJECT_ROOT:-.}\" && exec agy",
                description: "Antigravity CLI",
            },
            grok: {
                command: "command -v grok || curl -fsSL https://grok.com/product/build/install.sh | bash && cd \"${PROJECT_ROOT:-.}\" && exec grok",
                description: "Grok CLI",
            },
            copilot: {
                command: "command -v copilot || curl -fsSL https://gh.io/copilot-install | bash && cd \"${PROJECT_ROOT:-.}\" && exec copilot",
                description: "Copilot CLI",
            },
        },
    },
    devcontainer: {
        initializeCommand: "docker run --rm --user \"$(id -u):$(id -g)\" -e HOME=/tmp -v \"${localWorkspaceFolder}:/w\" -w /w node:26-trixie sh -c 'SKIP_CLEAN=YES npm install && npx wayuse build'",
        containerEnv: {
            PROJECT_ROOT: "${containerWorkspaceFolder}",
            WAYUSE_JWT_PUBLIC_KEY: "${localEnv:WAYUSE_JWT_PUBLIC_KEY}",
        },
    },
})
