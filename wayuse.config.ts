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
        sudo: true,
    },
    docker: {
        from: "node:26-trixie",
        env: {
            EDITOR: "vim",
        },
        ports: [
            // wayuse
            "0.0.0.0:9580:9580",
            // OpenCode
            // "127.0.0.1:4096:14096",
            // VS Code
            // "127.0.0.1:8000:18000",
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
        redir: {
            ports: {
                // OpenCode
                // 14096: "127.0.0.1:4096",
                // VS Code
                // 18000: "127.0.0.1:8000",
                // CDP
                // 19222: "127.0.0.1:9222",
            },
        },
        // vscode: {},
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
        containerEnv: {
            WAYUSE_JWT_PUBLIC_KEY: "${localEnv:WAYUSE_JWT_PUBLIC_KEY}",
        },
    },
})
