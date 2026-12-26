// The configs of the build tests, which set each value that the generated files reflect.

import {resolveConfig} from "../build/config.ts"

const input: Parameters<typeof resolveConfig>[0] = {
    node: {version: "24.11.1"},
    apps: {chrome: {channel: "beta", env: {LANGUAGE: "ja"}, policies: {AutoplayAllowlist: ["https://www.youtube.com"]}}},
    timezone: "Asia/Tokyo",
    screen: {width: 1920, height: 1080},
    packages: ["fonts-noto-cjk"],
    console: {signIn: "/sign-in/?next="},
}

export const config = resolveConfig(input, "wayuse.config.ts")

// With each feature that adds files to the console.
export const consoleConfig = resolveConfig({...input, apps: {...input.apps, opencode: {}, vscode: {}}, terminal: {run: {bash: {command: "bash"}}}}, "wayuse.config.ts")

export const uidConfig = resolveConfig({...input, user: {uid: 2000}}, "wayuse.config.ts")

// For the tests that read nothing of the console, whose scripts are most of the time of a build.
export const uidBareConfig = resolveConfig({...input, user: {uid: 2000}, console: false}, "wayuse.config.ts")
