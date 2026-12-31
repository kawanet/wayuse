import {defineConfig} from "@wayuse/build"

export default defineConfig({
    output: {
        dir: "docker/wayuse",
    },
    docker: {
        env: {WAYUSE_JWT_PUBLIC_KEY: true},
        from: "debian:trixie",
    },
})
