import {defineConfig} from "@wayuse/build"

export default defineConfig({
    output: {
        dir: ".devcontainer",
        runner: "devcontainer",
    },
    docker: {
        from: "mcr.microsoft.com/devcontainers/base:trixie",
    },
    user: {
        name: "vscode",
        uid: 1000,
    },
})
