import {defineConfig} from "@wayuse/build"

export default defineConfig({
    output: {
        dir: "docker/wayuse",
    },
    apps: {
        desktop: {},
        firefox: {
            policies: {
                DontCheckDefaultBrowser: true,
                // This accepts the terms of use of Firefox for everyone who uses it in the container.
                SkipTermsOfUse: true,
                UserMessaging: {SkipOnboarding: true},
            },
        },
    },
})
