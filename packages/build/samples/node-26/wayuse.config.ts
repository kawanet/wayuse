import {defineConfig} from "@wayuse/build"

export default defineConfig({
    output: {
        dir: "docker/wayuse",
    },
    docker: {
        from: "node:26-trixie",
    },
    node: {
        version: "none",
    },
    user: {
        name: "node",
        uid: 1000,
    },
})
