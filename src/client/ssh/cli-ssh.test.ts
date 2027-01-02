import assert from "node:assert/strict"
import {mkdtemp, rm} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {describe, it} from "node:test"
import {runCLI} from "../cli.ts"
import {sshArgsOf} from "./cli-ssh.ts"

const TITLE = "client/ssh/cli-ssh.test.ts"

// The lines of ssh -G that matter here, among others of the same form.
const configOf = (hostname: string, port: number) => `host box\nuser wayuse\nhostname ${hostname}\nport ${port}\ngatewayports no\n`

describe(TITLE, () => {
    const NODE = ["/usr/bin/node", "/opt/wayuse.js"]

    const urlOf = (config: string): string | undefined => {
        const [option, proxy] = sshArgsOf(config, ["box"], NODE)
        assert.equal(option, "-o")
        return /^ProxyCommand=env WAYUSE_URL="(.+?)" /.exec(proxy!)?.[1]
    }

    it("puts the way to the container ahead of the arguments, which stay as they are", () => {
        const args = ["-N", "-L", "8080:localhost:3000", "wayuse@localhost", "echo", "-p", "1"]
        const proxy = `ProxyCommand=env WAYUSE_URL="http://%h:%p/" '/usr/bin/node' '/opt/wayuse.js' ssh-proxy`
        assert.deepEqual(sshArgsOf(configOf("localhost", 9000), args, NODE), ["-o", proxy, "-p", "9000", ...args])
    })

    it("takes the port of wayuse for the default port of ssh", () => {
        assert.deepEqual(sshArgsOf(configOf("localhost", 22), ["-p", "22", "box"], NODE).slice(2), ["-p", "9580", "-p", "22", "box"])
    })

    it("speaks HTTPS to a port that ends in 443", () => {
        assert.equal(urlOf(configOf("localhost", 443)), "https://%h:%p/")
        assert.equal(urlOf(configOf("localhost", 8443)), "https://%h:%p/")
        assert.equal(urlOf(configOf("localhost", 4430)), "http://%h:%p/")
        assert.equal(urlOf(configOf("localhost", 8000)), "http://%h:%p/")
    })

    it("puts an IPv6 address in brackets", () => {
        assert.equal(urlOf(configOf("::1", 9580)), "http://[%h]:%p/")
    })

    it("quotes the paths for the shell and for the % of ssh", () => {
        const [, proxy] = sshArgsOf(configOf("localhost", 9580), ["box"], ["/a b/node", "/it's 100%/wayuse.js"])
        assert.match(proxy!, / '\/a b\/node' '\/it'\\''s 100%%\/wayuse\.js' ssh-proxy$/)
    })

    it("names the files of --profile and --env-file to ssh-proxy, which reads default.env otherwise", () => {
        const [, proxy] = sshArgsOf(configOf("localhost", 9580), ["box"], NODE, ["/home/a b/first.env", "/home/a b/second.env"])
        assert.match(proxy!, / --env-file='\/home\/a b\/first\.env' --env-file='\/home\/a b\/second\.env' ssh-proxy$/)
    })

    it("adds nothing when ssh connects to no host", () => {
        assert.deepEqual(sshArgsOf("", ["-V"], NODE), ["-V"])
    })

    it("ends in the name of the file when the profile has none", async t => {
        const config = await mkdtemp(join(tmpdir(), "wayuse-ssh-"))
        t.after(() => rm(config, {recursive: true}))
        const err: string[] = []
        const code = await runCLI(["--profile", "nosuch", "ssh", "box"], {env: {XDG_CONFIG_HOME: config}, stdout: {write: () => assert.fail("unexpected output")}, stderr: {write: data => err.push(String(data))}})
        assert.equal(code, 95)
        assert.match(err.join(""), /nosuch\.env: not found\n$/)
    })
})
