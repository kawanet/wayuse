import assert from "node:assert/strict"
import {mkdtemp, readFile, readdir, rm, stat} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {describe, it} from "node:test"
import {resolveConfig} from "./config.ts"
import {writeBuildDir} from "./write-build-dir.ts"

const TITLE = "build/write-build-dir-image.test.ts"

describe(TITLE, () => {
    const config = resolveConfig({
        node: {version: "24.11.1"},
        apps: {chrome: {channel: "beta", env: {LANGUAGE: "ja"}, policies: {AutoplayAllowlist: ["https://www.youtube.com"]}}},
        timezone: "Asia/Tokyo",
        user: {uid: 2000},
        screen: {width: 1920, height: 1080},
        packages: ["fonts-noto-cjk"],
        console: {signIn: "/sign-in/?next="},
    }, "wayuse.config.ts")

    it("starts the container by scripts the image has", async () => {
        const outdir = await mkdtemp(join(tmpdir(), "wayuse-"))
        try {
            await writeBuildDir(config, outdir)
            const dockerfile = await readFile(join(outdir, "Dockerfile"), "utf8")
            const scripts = JSON.parse(dockerfile.match(/^CMD (.+)$/m)![1]!) as string[]
            for (const script of scripts) {
                assert.equal((await stat(join(outdir, "rootfs", script))).mode & 0o111, 0o111, script)
            }
        } finally {
            await rm(outdir, {recursive: true, force: true})
        }
    })

    it("holds one script per service, and writes the directory anew for the settings it is given", async () => {
        const outdir = await mkdtemp(join(tmpdir(), "wayuse-"))
        const servicesOf = async () => (await readdir(join(outdir, "rootfs/opt/wayuse/service.d"))).sort()
        try {
            await writeBuildDir(config, outdir)
            assert.deepEqual(await servicesOf(), ["chrome-start.sh", "dbus-start.sh", "server-start.sh", "sway-start.sh", "wayvnc-start.sh"])

            await writeBuildDir(resolveConfig({}, "wayuse.config.ts"), outdir)
            assert.deepEqual(await servicesOf(), ["dbus-start.sh", "server-start.sh", "sway-start.sh", "wayvnc-start.sh"])
        } finally {
            await rm(outdir, {recursive: true, force: true})
        }
    })

    // A wayvnc that ends is started again alone, by a supervise.sh of its own.
    it("starts each wayvnc by scripts the image has", async () => {
        const outdir = await mkdtemp(join(tmpdir(), "wayuse-"))
        try {
            await writeBuildDir(config, outdir)
            const start = await readFile(join(outdir, "rootfs/opt/wayuse/service.d/wayvnc-start.sh"), "utf8")
            const scripts = [...new Set(start.match(/\/opt\/wayuse\/bin\/[\w-]+\.sh/g))].sort()
            assert.deepEqual(scripts, ["/opt/wayuse/bin/supervise.sh", "/opt/wayuse/bin/wayvnc-one.sh"])
            for (const script of scripts) {
                assert.equal((await stat(join(outdir, "rootfs", script))).mode & 0o111, 0o111, script)
            }
        } finally {
            await rm(outdir, {recursive: true, force: true})
        }
    })
})
