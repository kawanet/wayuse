import {defineConfig} from "@wayuse/build"

export default defineConfig({
    output: {
        dir: "docker/wayuse",
    },
    docker: {
        env: {WAYUSE_JWT_PUBLIC_KEY: true},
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
