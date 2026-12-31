import assert from "node:assert/strict"
import {mkdir, mkdtemp, rm, writeFile} from "node:fs/promises"
import {homedir, tmpdir} from "node:os"
import {join} from "node:path"
import {after, before, describe, it} from "node:test"
import type {CLIIO, Env} from "./cli-io.ts"
import {profileFileOf, withEnvFiles} from "./cli-profile.ts"
import {runCLI} from "./cli.ts"

const TITLE = "client/cli-profile.test.ts"

describe(TITLE, () => {
    let config: string

    // A home directory whose configuration has a default profile, with the key in it and in a file of its own.
    let home: string

    before(async () => {
        config = await mkdtemp(join(tmpdir(), "wayuse-profile-"))
        await mkdir(join(config, "wayuse", "keys"), {recursive: true})
        await writeFile(join(config, "wayuse", "first.env"), "WAYUSE_URL=http://first.test/\n")
        await writeFile(join(config, "wayuse", "second.env"), "WAYUSE_URL=http://second.test/\n")
        await writeFile(join(config, "other.env"), "WAYUSE_URL=http://other.test/\n")

        const {stdout} = await run(["jwt", "keygen"])
        await writeFile(join(config, "wayuse", "keys", "first.env"), stdout)

        home = await mkdtemp(join(tmpdir(), "wayuse-home-"))
        await mkdir(join(home, ".config", "wayuse"), {recursive: true})
        await writeFile(join(home, ".config", "wayuse", "default.env"), `WAYUSE_URL=http://default.test/\n${stdout}`)
        await writeFile(join(home, ".config", "wayuse", "key.env"), stdout)
    })

    after(async () => {
        await rm(config, {recursive: true})
        await rm(home, {recursive: true})
    })

    // No server: jwt sign makes its link from WAYUSE_URL and the private key alone.
    const run = async (args: string[], env: Env = {}, load?: CLIIO["load"]) => {
        const out: (string | Uint8Array)[] = []
        const err: string[] = []
        const code = await runCLI(args, {env: {XDG_CONFIG_HOME: config, ...env}, stdout: {write: data => out.push(data)}, stderr: {write: data => err.push(String(data))}, load})
        return {code, stdout: out.join(""), stderr: err.join("")}
    }

    const SIGN = ["jwt", "sign", "--sub", "alice", "--format", "url"]

    it("finds the file under XDG_CONFIG_HOME, or under .config of the home directory", () => {
        assert.equal(profileFileOf("first", {XDG_CONFIG_HOME: "/xdg", HOME: "/home/alice"}), join("/xdg", "wayuse", "first.env"))
        assert.equal(profileFileOf("first", {HOME: "/home/alice"}), join("/home/alice", ".config", "wayuse", "first.env"))
        assert.equal(profileFileOf("first", {XDG_CONFIG_HOME: "relative", HOME: "/home/alice"}), join("/home/alice", ".config", "wayuse", "first.env"))
        assert.equal(profileFileOf("first", {}), join(homedir(), ".config", "wayuse", "first.env"))
    })

    it("takes a / in the name for a directory, and no path from the root", () => {
        assert.equal(profileFileOf("keys/first", {XDG_CONFIG_HOME: "/xdg"}), join("/xdg", "wayuse", "keys", "first.env"))
        assert.throws(() => profileFileOf("/keys/first", {XDG_CONFIG_HOME: "/xdg"}), /^Error: --profile takes a name: \/keys\/first$/)
        assert.throws(() => profileFileOf("", {XDG_CONFIG_HOME: "/xdg"}), /^Error: --profile takes a name: $/)
    })

    it("reads the variables of each profile, and the last one named wins", async () => {
        const one = await run(["--profile", "keys/first", "--profile", "first", ...SIGN])
        assert.equal(one.stderr, "")
        assert.match(one.stdout, /^http:\/\/first\.test\/console\//)

        const two = await run(["--profile", "keys/first", "--profile", "first", "--profile", "second", ...SIGN])
        assert.match(two.stdout, /^http:\/\/second\.test\/console\//)
    })

    it("gives way to --env-file and to the environment", async () => {
        const other = join(config, "other.env")
        const file = await run(["--env-file", other, "--profile", "keys/first", "--profile", "first", ...SIGN])
        assert.match(file.stdout, /^http:\/\/other\.test\/console\//)

        const env = await run(["--profile", "keys/first", "--profile", "first", ...SIGN], {WAYUSE_URL: "http://env.test/"})
        assert.match(env.stdout, /^http:\/\/env\.test\/console\//)
    })

    it("reads the profile into the environment of another package", async () => {
        const processEnv: Env = {}
        const load = async () => ({CLI: async () => 0})
        await runCLI(["--profile", "first", "build"], {env: {XDG_CONFIG_HOME: config}, processEnv, stdout: {write: () => 0}, stderr: {write: () => 0}, load})
        assert.deepEqual(processEnv, {WAYUSE_URL: "http://first.test/"})
    })

    it("ends in the name of the file when there is none, and in where the help is for a path or after the command", async () => {
        const missing = await run(["--profile", "nosuch", ...SIGN])
        assert.equal(missing.code, 95)
        assert.equal(missing.stderr, `${join(config, "wayuse", "nosuch.env")}: not found\n`)

        const path = await run(["--profile", join(config, "other"), ...SIGN])
        assert.equal(path.code, 95)
        assert.match(path.stderr, /^--profile takes a name: .*\nwayuse \S+\. Run "wayuse jwt --help"/)

        const late = await run([...SIGN, "--profile", "first"])
        assert.equal(late.code, 95)
        assert.match(late.stderr, /^Unknown option '--profile'/)
        assert.match((await run([...SIGN, "--env-file", "x.env"])).stderr, /^Unknown option '--env-file'/)
    })

    it("reads no stream of the command line", () => {
        const unread = () => assert.fail("unexpected read")
        const io: CLIIO = {
            env: {},
            envFiles: [join(config, "wayuse", "first.env")],
            get stdin() {
                return unread()
            },
            get stdout() {
                return unread()
            },
            get stderr() {
                return unread()
            },
        }
        assert.equal(withEnvFiles(io).env.WAYUSE_URL, "http://first.test/")
    })

    it("reads default.env when no file is named", async () => {
        const xdg = await run(SIGN, {XDG_CONFIG_HOME: join(home, ".config")})
        assert.equal(xdg.stderr, "")
        assert.match(xdg.stdout, /^http:\/\/default\.test\/console\//)

        const dotConfig = await run(SIGN, {XDG_CONFIG_HOME: undefined, HOME: home})
        assert.match(dotConfig.stdout, /^http:\/\/default\.test\/console\//)

        const env = await run(SIGN, {XDG_CONFIG_HOME: undefined, HOME: home, WAYUSE_URL: "http://env.test/"})
        assert.match(env.stdout, /^http:\/\/env\.test\/console\//)
    })

    // The URL would be that of default.env, if it were read under the file named.
    it("reads no default.env with --profile or --env-file", async () => {
        const profile = await run(["--profile", "key", ...SIGN], {HOME: home, XDG_CONFIG_HOME: undefined})
        assert.equal(profile.stderr, "")
        assert.match(profile.stdout, /^http:\/\/127\.0\.0\.1:9580\/console\//)

        const key = join(home, ".config", "wayuse", "key.env")
        const file = await run(["--env-file", key, ...SIGN], {HOME: home, XDG_CONFIG_HOME: undefined})
        assert.match(file.stdout, /^http:\/\/127\.0\.0\.1:9580\/console\//)
    })

    it("goes without default.env when there is none, or when the environment names no directory", async () => {
        const none = await run(SIGN)
        assert.equal(none.code, 95)
        assert.match(none.stderr, /^WAYUSE_JWT_PRIVATE_KEY is not set\n/)

        const unnamed = await run(SIGN, {XDG_CONFIG_HOME: undefined})
        assert.equal(unnamed.code, 95)
        assert.match(unnamed.stderr, /^WAYUSE_JWT_PRIVATE_KEY is not set\n/)
    })
})
