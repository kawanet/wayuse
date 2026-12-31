import {defineConfig} from "@wayuse/build"

export default defineConfig({
    output: {
        dir: ".devcontainer",
        runner: "devcontainer",
    },
    docker: {
        env: {WAYUSE_JWT_PUBLIC_KEY: true},
        from: "mcr.microsoft.com/devcontainers/base:trixie",
    },
    user: {
        name: "vscode",
        uid: 1000,
    },
})
