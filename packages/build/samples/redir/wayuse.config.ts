import {defineConfig} from "@wayuse/build"

export default defineConfig({
    output: {
        dir: "docker/wayuse",
    },
    apps: {
        chrome: {},
        redir: {
            ports: {
                8787: "host.docker.internal:8787",
            },
        },
    },
})
