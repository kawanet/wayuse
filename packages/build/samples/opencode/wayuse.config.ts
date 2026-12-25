import {defineConfig} from "@wayuse/build"

export default defineConfig({
    output: {
        dir: "docker/wayuse",
    },
    docker: {
        ports: [
            "127.0.0.1:9580:9580",
            "127.0.0.1:4096:14096",
        ],
    },
    apps: {
        opencode: {},
        redir: {
            ports: {
                14096: "127.0.0.1:4096",
            },
        },
    },
})
