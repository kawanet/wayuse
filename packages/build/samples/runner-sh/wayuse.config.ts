import {defineConfig} from "@wayuse/build"

export default defineConfig({
    output: {
        dir: "docker/wayuse",
        runner: "sh",
    },
    docker: {
        env: {WAYUSE_JWT_PUBLIC_KEY: true},
    },
})
