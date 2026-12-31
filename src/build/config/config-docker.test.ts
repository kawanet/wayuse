import type {WayuseBuild} from "@wayuse/build"
import assert from "node:assert/strict"
import {describe, it} from "node:test"
import {ConfigError} from "./config-check.ts"
import {dockerOf} from "./config-docker.ts"

const TITLE = "build/config/config-docker.test.ts"

describe(TITLE, () => {
    it("takes a Docker volume name alone for docker.homeVolume", () => {
        assert.equal(dockerOf({}).homeVolume, undefined)
        assert.equal(dockerOf({docker: {homeVolume: "Shared.Home-1_a"}}).homeVolume, "Shared.Home-1_a")
        for (const homeVolume of ["", "x", ".home", "-home", "_home", "./data", "home:/home/user", "a b", "a$USER", "a,b", 42]) {
            assert.throws(() => dockerOf({docker: {homeVolume}} as WayuseBuild.Config), /config\.docker\.homeVolume/)
        }
    })

    it("takes an absolute path of the container for docker.workspaceFolder", () => {
        assert.equal(dockerOf({}).workspaceFolder, undefined)
        for (const workspaceFolder of ["/workspaces/myproject", "/workspaces/.my_project.1", "/srv", "/workspaces/日本語"]) {
            assert.equal(dockerOf({docker: {workspaceFolder}}).workspaceFolder, workspaceFolder)
        }
        for (const workspaceFolder of ["", "/", "myproject", "./myproject", "~/myproject", "/my project", "/a\nRUN id", "/a,readonly", "/a:ro", "/$HOME", "/a\"", "/a'", "/a`id`", "/a\\", true]) {
            assert.throws(() => dockerOf({docker: {workspaceFolder}} as WayuseBuild.Config), /config\.docker\.workspaceFolder/, String(workspaceFolder))
        }
    })

    it("publishes the server on this host alone unless docker.ports says otherwise", () => {
        assert.deepEqual(dockerOf({}).ports, ["127.0.0.1:9580:9580"])
        assert.deepEqual(dockerOf({docker: {}}).ports, ["127.0.0.1:9580:9580"])
        assert.deepEqual(dockerOf({docker: {ports: ["0.0.0.0:19580:9580"]}}).ports, ["0.0.0.0:19580:9580"])
        assert.deepEqual(dockerOf({docker: {ports: ["127.0.0.1:9580:9580", "127.0.0.1:9222:9223"]}}).ports, ["127.0.0.1:9580:9580", "127.0.0.1:9222:9223"])
        assert.deepEqual(dockerOf({docker: {ports: []}}).ports, [])
    })

    it("builds on the image docker.from names, and leaves the default to the Dockerfile", () => {
        assert.equal(dockerOf({}).from, undefined)
        assert.equal(dockerOf({docker: {from: "debian:trixie"}}).from, "debian:trixie")
        assert.equal(dockerOf({docker: {from: "registry.test:5000/base@sha256:0123"}}).from, "registry.test:5000/base@sha256:0123")
    })

    it("refuses an image that would break the Dockerfile", () => {
        for (const from of ["", "debian trixie", "debian:trixie\nRUN id", 13]) {
            assert.throws(() => dockerOf({docker: {from}} as unknown as WayuseBuild.Config), ConfigError)
        }
    })

    it("takes any text on one line, or true, as a value of docker.env", () => {
        const env = {EDITOR: "vim", EMPTY: "", _TEXT: "it's \"$(date)\" `id` \\", LANG: "ja_JP.UTF-8", PASSED: true} as const
        assert.equal(dockerOf({}).env, undefined)
        assert.deepEqual(dockerOf({docker: {env}}).env, env)
    })

    it("refuses docker.env that would break the Dockerfile or the container", () => {
        const refused: [string, unknown][] = [
            ["a name with a space", {"A B": "1"}],
            ["a name that starts with a digit", {"1A": "1"}],
            ["a value that is neither a string nor true", {A: 1}],
            ["a value of false", {A: false}],
            ["a value that is not given", {A: undefined}],
            ["a value on two lines", {A: "1\nRUN id"}],
            ["a list", ["A=1"]],
            ["the PATH", {PATH: "/usr/bin"}],
            ["the home of the user", {HOME: "/root"}],
            ["a variable of the image's sway", {XDG_RUNTIME_DIR: "/tmp"}],
        ]
        for (const [name, env] of refused) {
            assert.throws(() => dockerOf({docker: {env}} as WayuseBuild.Config), ConfigError, name)
        }
    })

    it("leaves the syntax of a port to Docker", () => {
        const ports = ["9580", "9580:9580", "[::1]:9580:9580", "127.0.0.1:9000-9010:9000-9010", "127.0.0.1:5353:5353/udp", "999.999.999.999:0:65536"]
        assert.deepEqual(dockerOf({docker: {ports}}).ports, ports)
    })

    it("refuses a port that would break the files it is written into", () => {
        const refused: [string, unknown][] = [
            ["shell syntax", "127.0.0.1:9580:9580; id"],
            ["a quote", "127.0.0.1:9580:9580\""],
            ["a space", "127.0.0.1:9580 :9580"],
            ["a variable", "$PORT:9580"],
            ["an empty one", ""],
            ["a number", 9580],
        ]
        for (const [name, port] of refused) {
            assert.throws(() => dockerOf({docker: {ports: [port]}} as WayuseBuild.Config), ConfigError, name)
        }
        assert.throws(() => dockerOf({docker: {ports: "127.0.0.1:9580:9580"}} as unknown as WayuseBuild.Config), ConfigError)
        assert.throws(() => dockerOf({docker: {port: 9580}} as WayuseBuild.Config), ConfigError)
    })

    it("names the host as docker.hostname or docker.uts says, and leaves it to Docker otherwise", () => {
        assert.deepEqual(dockerOf({}), {ports: ["127.0.0.1:9580:9580"]})
        assert.deepEqual(dockerOf({docker: {hostname: "myhost-wayuse"}}), {ports: ["127.0.0.1:9580:9580"], hostname: "myhost-wayuse"})
        assert.equal(dockerOf({docker: {hostname: "wayuse.test"}}).hostname, "wayuse.test")
        assert.equal(dockerOf({docker: {hostname: "MyHost-2"}}).hostname, "MyHost-2")
        assert.equal(dockerOf({docker: {hostname: "DESKTOP_01-wayuse"}}).hostname, "DESKTOP_01-wayuse")
        assert.equal(dockerOf({docker: {hostname: "a".repeat(64)}}).hostname, "a".repeat(64))
        assert.deepEqual(dockerOf({docker: {uts: "host"}}), {ports: ["127.0.0.1:9580:9580"], uts: "host"})
    })

    it("refuses a host name that Docker would take but is not one", () => {
        const refused: [string, unknown][] = [
            ["an empty one", ""],
            ["a mark", "wayuse!"],
            ["a space", "my host"],
            ["a hyphen first", "-wayuse"],
            ["a hyphen last", "wayuse-"],
            ["a dot last", "wayuse."],
            ["two dots", "my..host"],
            ["65 characters", "a".repeat(65)],
            ["shell syntax", "wayuse;id"],
            ["a quote", "wayuse\""],
            ["a number", 1],
        ]
        for (const [name, hostname] of refused) {
            assert.throws(() => dockerOf({docker: {hostname}} as WayuseBuild.Config), ConfigError, name)
        }
    })

    it("takes docker.shmSize with a unit", () => {
        assert.equal(dockerOf({}).shmSize, undefined)
        assert.equal(dockerOf({docker: {shmSize: "512m"}}).shmSize, "512m")
        assert.equal(dockerOf({docker: {shmSize: "1g"}}).shmSize, "1g")
        assert.equal(dockerOf({docker: {shmSize: "65536k"}}).shmSize, "65536k")
        const refused: unknown[] = ["256", "", "0m", "1.5g", "-1g", "64 m", "64mb", "64M", 64]
        for (const shmSize of refused) {
            assert.throws(() => dockerOf({docker: {shmSize}} as WayuseBuild.Config), ConfigError, String(shmSize))
        }
    })

    it("keeps docker.volumes and docker.mounts as they are written", () => {
        const volumes = ["./packages/server:/opt/server:ro", "/srv/data:/data"]
        const mounts = ["source=./packages/wayuse,target=/opt/wayuse,type=bind,readonly"]
        assert.deepEqual(dockerOf({docker: {volumes, mounts}}), {ports: ["127.0.0.1:9580:9580"], volumes, mounts})
        assert.deepEqual(dockerOf({docker: {volumes: [], mounts: []}}), {ports: ["127.0.0.1:9580:9580"], volumes: [], mounts: []})
        assert.equal(dockerOf({}).volumes, undefined)
        assert.equal(dockerOf({}).mounts, undefined)
    })

    it("refuses docker.volumes and docker.mounts that the generated files could not say as they are", () => {
        const refused: [string, unknown][] = [
            ["a variable in docker.volumes", {volumes: ["./data:/$DATA"]}],
            ["a volume in docker.mounts", {mounts: ["type=volume,source=data,target=/data"]}],
            ["a variable in docker.mounts", {mounts: ["type=bind,source=./data,target=/$DATA"]}],
            ["a string in place of a list", {volumes: "./data:/data"}],
            ["null items", {mounts: [null]}],
        ]
        for (const [name, docker] of refused) {
            assert.throws(() => dockerOf({docker} as WayuseBuild.Config), ConfigError, name)
        }
    })

    it("takes docker.uts of \"host\" alone, and not with docker.hostname, as Docker does", () => {
        const refused: unknown[] = ["private", "", "HOST", true]
        for (const uts of refused) {
            assert.throws(() => dockerOf({docker: {uts}} as WayuseBuild.Config), ConfigError, String(uts))
        }
        assert.throws(() => dockerOf({docker: {hostname: "myhost-wayuse", uts: "host"}}), ConfigError)
    })
})
