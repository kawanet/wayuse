import {defineConfig} from "@wayuse/build"

export default defineConfig({
    output: {
        dir: ".devcontainer",
        runner: "devcontainer",
    },
    docker: {
        from: "mcr.microsoft.com/devcontainers/javascript-node:26-trixie",
    },
    node: {
        version: "none",
    },
    user: {
        name: "node",
        uid: 1000,
    },
})
