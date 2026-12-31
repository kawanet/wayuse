import {defineConfig} from "@wayuse/build"

export default defineConfig({
    output: {
        dir: "docker/wayuse",
    },
    docker: {
        env: {WAYUSE_JWT_PUBLIC_KEY: true},
        ports: [
            "127.0.0.1:9580:9580",
            "127.0.0.1:8000:18000",
        ],
    },
    apps: {
        vscode: {},
        redir: {
            ports: {
                18000: "127.0.0.1:8000",
            },
        },
    },
})
