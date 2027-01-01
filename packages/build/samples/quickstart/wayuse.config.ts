import {defineConfig} from "@wayuse/build"
import os from "node:os"

export default defineConfig({
    output: {
        dir: "docker/wayuse",
    },
    docker: {
        // from: "ubuntu:26.04",
        env: {
            // The container takes these from the host as it starts.
            WAYUSE_JWT_PUBLIC_KEY: true,
            WAYUSE_SCREEN_OUTPUTS: true,
        },
        ports: [
            "127.0.0.1:9580:9580",
        ],
        hostname: `${os.hostname().split(".")[0]}-wayuse`,
        // homeVolume: "myproject_home_wayuse",
        // Run mkdir -p downloads documents before enabling these binds.
        volumes: [
            // "./downloads:/home/wayuse/Downloads",
        ],
        mounts: [
            // "type=bind,source=./documents,target=/home/wayuse/Documents,readonly",
        ],
    },
    node: {
        version: process.versions.node,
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
    },
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    user: {
        name: "wayuse",
        uid: Math.max(process.getuid?.() ?? 0, 1000),
        sudo: false,
    },
    screen: {
        outputs: 1,
        width: 1280,
        height: 960,
        minWidth: 500,
        minHeight: 500,
        maxWidth: 1920,
        maxHeight: 1920,
        bgColor: "#94B5FF",
    },
    packages: [
        // "fonts-noto-cjk",
        // "fonts-noto-color-emoji",
        "fonts-noto-core",
    ],
    terminal: {
        exec: {},
        // ssh: {},
        run: {
            bash: {
                command: "/usr/bin/bash",
                description: "Bash shell",
            },
        },
    },
})
