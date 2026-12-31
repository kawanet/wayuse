import {defineConfig} from "@wayuse/build"

export default defineConfig({
    output: {
        dir: ".devcontainer",
        runner: "devcontainer",
    },
    docker: {
        env: {WAYUSE_JWT_PUBLIC_KEY: true},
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
