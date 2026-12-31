import {defineConfig} from "@wayuse/build"

export default defineConfig({
    output: {
        dir: ".devcontainer",
        runner: "devcontainer",
    },
    docker: {
        env: {WAYUSE_JWT_PUBLIC_KEY: true},
    },
})
