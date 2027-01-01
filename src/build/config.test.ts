import type {WayuseBuild} from "@wayuse/build"
import assert from "node:assert/strict"
import {describe, it} from "node:test"
import {ECDSA_LINE, ED25519_LINE} from "../test-utils/ssh-public-keys.ts"
import {resolveConfig} from "./config.ts"
import {ConfigError} from "./config/config-check.ts"
import {DEFAULT_POLICIES} from "./config/config-chrome.ts"
import {DEFAULT_POLICIES as FIREFOX_POLICIES} from "./config/config-firefox.ts"

const TITLE = "build/config.test.ts"

describe(TITLE, () => {
    it("fills in every default", () => {
        const config = resolveConfig({}, "wayuse.config.ts")
        assert.match(config.wayuse.build.version, /^\d+\.\d+\.\d+/)
        assert.equal(config.node.version, process.versions.node)
        assert.deepEqual(config.apps, {})
        assert.deepEqual(config.screen, {outputs: 1, width: 1280, height: 960, minWidth: 500, minHeight: 500, maxWidth: 1920, maxHeight: 1920, bgColor: "#94B5FF"})
        assert.deepEqual(config.packages, [])
        assert.deepEqual(config.auth, {audience: "wayuse"})
        assert.deepEqual(config.console, {})
        assert.equal(config.terminal, undefined)
    })

    it("keeps the file name of the configuration", () => {
        assert.equal(resolveConfig({}, "chrome.config.ts").wayuse.build.config, "chrome.config.ts")
    })

    it("installs Chrome only when its key is present", () => {
        assert.deepEqual(resolveConfig({apps: {chrome: {}}}, "wayuse.config.ts").apps, {chrome: {channel: "stable", env: {}, policies: DEFAULT_POLICIES}})
        assert.deepEqual(resolveConfig({apps: {chrome: {userAgent: ""}}}, "wayuse.config.ts").apps, {chrome: {channel: "stable", env: {}, policies: DEFAULT_POLICIES}})
        assert.equal(resolveConfig({apps: {chrome: {userAgent: "Test/1.0"}}}, "wayuse.config.ts").apps.chrome?.userAgent, "Test/1.0")
        assert.deepEqual(resolveConfig({apps: {}}, "wayuse.config.ts").apps, {})
    })

    it("installs redir only when its key is present, with the ports as given", () => {
        const ports = {9223: "127.0.0.1:9222", 18081: "host.docker.internal:18081"}
        assert.deepEqual(resolveConfig({apps: {redir: {ports}}}, "wayuse.config.ts").apps, {redir: {ports}})
    })

    it("leaves redir out without a port", () => {
        assert.deepEqual(resolveConfig({apps: {redir: {ports: {}}}}, "wayuse.config.ts").apps, {})
        assert.deepEqual(resolveConfig({apps: {redir: {}}}, "wayuse.config.ts").apps, {})
    })

    it("keeps what is given", () => {
        const config = resolveConfig({
            node: {version: "24.11.1"},
            apps: {chrome: {channel: "beta", env: {LANGUAGE: "ja"}, policies: {AutoplayAllowlist: ["https://www.youtube.com"]}}},
            timezone: "Asia/Tokyo",
            screen: {outputs: 3, width: 1600, height: 900, minWidth: 800, minHeight: 600, maxWidth: 2048, maxHeight: 1536, bgColor: "#16297C"},
            packages: ["fonts-noto-cjk"],
            console: {signIn: "../../sign-in/?next=", vars: {title: "my-wayuse"}},
        }, "wayuse.config.ts")
        assert.equal(config.node.version, "24.11.1")
        // The policies given are all there is: the defaults are not kept beside them.
        assert.deepEqual(config.apps.chrome, {channel: "beta", env: {LANGUAGE: "ja"}, policies: {AutoplayAllowlist: ["https://www.youtube.com"]}})
        assert.equal(config.timezone, "Asia/Tokyo")
        assert.deepEqual(config.screen, {outputs: 3, width: 1600, height: 900, minWidth: 800, minHeight: 600, maxWidth: 2048, maxHeight: 1536, bgColor: "#16297C"})
        assert.deepEqual(config.packages, ["fonts-noto-cjk"])
        // The values of vars go into the pages alone. The server would show this object to a client.
        assert.deepEqual(config.console, {signIn: "../../sign-in/?next="})
    })

    it("gives Chrome no policy for an empty object, and the defaults for no value", () => {
        assert.deepEqual(resolveConfig({apps: {chrome: {policies: {}}}}, "wayuse.config.ts").apps.chrome?.policies, {})
        const policies = null as unknown as undefined
        assert.deepEqual(resolveConfig({apps: {chrome: {policies}}}, "wayuse.config.ts").apps.chrome?.policies, DEFAULT_POLICIES)
    })

    it("takes the audience of a token from auth.audience", () => {
        assert.deepEqual(resolveConfig({}, "wayuse.config.ts").auth, {audience: "wayuse"})
        assert.deepEqual(resolveConfig({auth: {}}, "wayuse.config.ts").auth, {audience: "wayuse"})
        assert.deepEqual(resolveConfig({auth: {audience: "https://example.test/"}}, "wayuse.config.ts").auth, {audience: "https://example.test/"})
    })

    it("leaves the console out of an image that says false for it", () => {
        assert.equal(resolveConfig({console: false}, "wayuse.config.ts").console, undefined)
        const console = null as unknown as undefined
        assert.deepEqual(resolveConfig({console}, "wayuse.config.ts").console, {})
    })

    it("keeps console.apiTools as it is given", () => {
        assert.deepEqual(resolveConfig({console: {apiTools: false}}, "wayuse.config.ts").console, {apiTools: false})
        assert.deepEqual(resolveConfig({console: {apiTools: true}}, "wayuse.config.ts").console, {apiTools: true})
        assert.deepEqual(resolveConfig({console: {}}, "wayuse.config.ts").console, {})
    })

    it("enables exec, named commands and SSH independently", () => {
        assert.equal(resolveConfig({terminal: {}}, "wayuse.config.ts").terminal, undefined)
        assert.equal(resolveConfig({terminal: {run: {}}}, "wayuse.config.ts").terminal, undefined)
        assert.deepEqual(resolveConfig({terminal: {exec: {}}}, "wayuse.config.ts").terminal, {exec: {}})
        const run = {bash: {command: "/usr/bin/bash"}, session: {command: "tmux attach || tmux", description: "Resume"}}
        assert.deepEqual(resolveConfig({terminal: {run}}, "wayuse.config.ts").terminal, {run})
        assert.deepEqual(resolveConfig({terminal: {ssh: {}}}, "wayuse.config.ts").terminal, {ssh: {}})
        assert.deepEqual(resolveConfig({terminal: {ssh: {inheritContext: false}}}, "wayuse.config.ts").terminal, {ssh: {}})
        assert.deepEqual(resolveConfig({terminal: {ssh: {inheritContext: true}}}, "wayuse.config.ts").terminal, {ssh: {inheritContext: true}})
        const terminal = null as unknown as undefined
        assert.equal(resolveConfig({terminal}, "wayuse.config.ts").terminal, undefined)
    })

    it("takes the key lines of SSH, and leaves out blank lines and comments", () => {
        const ssh = (authorizedKeys: string[]) => resolveConfig({terminal: {ssh: {authorizedKeys}}}, "wayuse.config.ts").terminal
        assert.deepEqual(ssh([`# mine\n\n${ED25519_LINE}\r\n${ECDSA_LINE}\n`, ED25519_LINE]), {ssh: {authorizedKeys: [ED25519_LINE, ECDSA_LINE, ED25519_LINE]}})
        assert.deepEqual(ssh([]), {ssh: {}})
        const both = resolveConfig({terminal: {ssh: {inheritContext: true, authorizedKeys: [ECDSA_LINE]}}}, "wayuse.config.ts").terminal
        assert.deepEqual(both, {ssh: {inheritContext: true, authorizedKeys: [ECDSA_LINE]}})
    })

    it("does not show a line of authorizedKeys in its error, as the line may be a private key", () => {
        const input = {terminal: {ssh: {authorizedKeys: ["-----BEGIN OPENSSH PRIVATE KEY-----"]}}}
        assert.throws(() => resolveConfig(input, "wayuse.config.ts"), error => error instanceof ConfigError && /authorizedKeys\[0\]/.test(error.message) && !error.message.includes("PRIVATE"))
    })

    it("leaves out a package without a value", () => {
        const packages = ["curl", null, undefined, "git"] as string[]
        assert.deepEqual(resolveConfig({packages}, "wayuse.config.ts").packages, ["curl", "git"])
    })

    it("has the desktop only in an image that asks for it", () => {
        assert.deepEqual(resolveConfig({apps: {desktop: {}}}, "wayuse.config.ts").apps, {desktop: {}})
        assert.deepEqual(resolveConfig({apps: {desktop: undefined}}, "wayuse.config.ts").apps, {})
    })

    it("has Firefox only in an image that asks for it", () => {
        assert.deepEqual(resolveConfig({apps: {firefox: {}}}, "wayuse.config.ts").apps, {firefox: {policies: FIREFOX_POLICIES}})
        assert.deepEqual(resolveConfig({apps: {firefox: undefined}}, "wayuse.config.ts").apps, {})
    })

    it("takes the policies of Firefox as given, in place of the default", () => {
        const policiesOf = (policies: Record<string, unknown>) => resolveConfig({apps: {firefox: {policies}}}, "wayuse.config.ts").apps.firefox?.policies
        assert.deepEqual(policiesOf({DisableTelemetry: true}), {DisableTelemetry: true})
        assert.deepEqual(policiesOf({}), {})
    })

    it("has opencode only in an image that asks for it", () => {
        assert.deepEqual(resolveConfig({apps: {opencode: {}}}, "wayuse.config.ts").apps, {opencode: {}})
        assert.deepEqual(resolveConfig({apps: {opencode: undefined}}, "wayuse.config.ts").apps, {})
    })

    it("has VS Code only in an image that asks for it", () => {
        assert.deepEqual(resolveConfig({apps: {vscode: {}}}, "wayuse.config.ts").apps, {vscode: {}})
        assert.deepEqual(resolveConfig({apps: {vscode: undefined}}, "wayuse.config.ts").apps, {})
    })

    it("has no screen for 0, and does not check the items that describe one", () => {
        assert.equal("screen" in resolveConfig({screen: {outputs: 0}}, "wayuse.config.ts"), false)
        assert.equal("screen" in resolveConfig({screen: {outputs: 0, width: 1.5, minWidth: 9999, bgColor: "blue"}}, "wayuse.config.ts"), false)
    })

    it("names the application that needs a screen", () => {
        assert.throws(() => resolveConfig({screen: {outputs: 0}, apps: {firefox: {}}}, "wayuse.config.ts"), /^Error: config\.screen\.outputs is 0, and config\.apps\.firefox is set\./)
    })

    it("refuses a console without a page, and takes one with any", () => {
        const input = {screen: {outputs: 0}, console: {apiTools: false}}
        assert.throws(() => resolveConfig(input, "wayuse.config.ts"), /^Error: config\.console has no page to show\./)
        assert.doesNotThrow(() => resolveConfig({...input, console: false}, "wayuse.config.ts"))
        assert.doesNotThrow(() => resolveConfig({...input, terminal: {run: {bash: {command: "bash"}}}}, "wayuse.config.ts"))
        assert.doesNotThrow(() => resolveConfig({...input, screen: {}}, "wayuse.config.ts"))
    })

    it("keeps the build directory out of the resolved configuration", () => {
        assert.deepEqual(resolveConfig({output: {dir: "my-wayuse"}}, "wayuse.config.ts"), resolveConfig({}, "wayuse.config.ts"))
    })

    // Each case is a value that would otherwise reach a Dockerfile or a shell script.
    const refused: [string, unknown][] = [
        ["a misspelled key", {timezome: "Asia/Tokyo"}],
        ["a version range", {node: {version: "^24"}}],
        ["a version with a prefix", {node: {version: "v24.11.1"}}],
        ["an unknown application", {apps: {safari: {}}}],
        ["an unknown channel", {apps: {chrome: {channel: "canary"}}}],
        ["an environment name with a space", {apps: {chrome: {env: {"A B": "1"}}}}],
        ["an environment value that is not a string", {apps: {chrome: {env: {A: 1}}}}],
        ["policies in a list", {apps: {chrome: {policies: ["AutoplayAllowlist"]}}}],
        ["a User-Agent that is not a string", {apps: {chrome: {userAgent: 1}}}],
        ["a User-Agent on two lines", {apps: {chrome: {userAgent: "Test/1.0\nX-Other: 1"}}}],
        ["policies as the name of a file", {apps: {chrome: {policies: "./chrome-policies.json"}}}],
        ["an item of the desktop", {apps: {desktop: {packages: ["foot"]}}}],
        ["a desktop that is only said to be there", {apps: {desktop: true}}],
        ["an item of Firefox", {apps: {firefox: {channel: "beta"}}}],
        ["policies of Firefox in a list", {apps: {firefox: {policies: ["DisableTelemetry"]}}}],
        ["a Firefox that is only said to be there", {apps: {firefox: true}}],
        ["an item of opencode", {apps: {opencode: {version: "2.6.7"}}}],
        ["an opencode that is only said to be there", {apps: {opencode: true}}],
        ["opencode in an image without the console", {console: false, apps: {opencode: {}}}],
        ["an item of VS Code", {apps: {vscode: {port: 8000}}}],
        ["VS Code in an image without the console", {console: false, apps: {vscode: {}}}],
        ["a redir port that is not a number", {apps: {redir: {ports: {cdp: "127.0.0.1:9222"}}}}],
        ["a redir port below 1024", {apps: {redir: {ports: {80: "127.0.0.1:8080"}}}}],
        ["a redir target with shell syntax", {apps: {redir: {ports: {9223: "127.0.0.1:9222; id"}}}}],
        ["a redir target with an option after it", {apps: {redir: {ports: {9223: "127.0.0.1:9222 -t 3"}}}}],
        ["a redir target that starts with a hyphen", {apps: {redir: {ports: {9223: "-t:3"}}}}],
        ["a redir target without a port", {apps: {redir: {ports: {9223: "127.0.0.1"}}}}],
        ["a redir target that is not a string", {apps: {redir: {ports: {9223: 9222}}}}],
        ["a time zone with shell syntax", {timezone: "Asia/Tokyo; rm -rf /"}],
        ["a time zone that climbs out of zoneinfo", {timezone: "../../etc/passwd"}],
        ["a package with shell syntax", {packages: ["curl && true"]}],
        ["packages that are not an array", {packages: "fonts-noto-cjk"}],
        ["a console that is only said to be there", {console: true}],
        ["API Tools that are a word", {console: {apiTools: "off"}}],
        ["an auth that is a word", {auth: "off"}],
        ["an auth that is a number", {auth: 0}],
        ["an empty audience", {auth: {audience: ""}}],
        ["an audience that is not a string", {auth: {audience: 1}}],
        ["an unknown item of auth", {auth: {aud: "wayuse"}}],
        ["a sign-in address on another origin", {console: {signIn: "https://example.test/sign-in/?next="}}],
        ["a sign-in address that starts with two slashes", {console: {signIn: "//example.test/sign-in/?next="}}],
        ["a sign-in address that runs a script", {console: {signIn: "javascript:alert(1)//"}}],
        ["a sign-in address with a space", {console: {signIn: "/sign in/?next="}}],
        ["a sign-in address that is not a string", {console: {signIn: true}}],
        ["a screen with a fraction", {screen: {width: 1280.5}}],
        ["a terminal that is only said to be there", {terminal: true}],
        ["terminal.shell", {terminal: {shell: "/bin/sh"}}],
        ["a list of commands", {terminal: {run: []}}],
        ["a bare command", {terminal: {run: {test: "ls"}}}],
        ["an empty name", {terminal: {run: {"": {command: "ls"}}}}],
        ["a missing command", {terminal: {run: {test: {}}}}],
        ["a blank command", {terminal: {run: {test: {command: " "}}}}],
        ["a command with a NUL", {terminal: {run: {test: {command: "ls\0"}}}}],
        ["a non-string description", {terminal: {run: {test: {command: "ls", description: 1}}}}],
        ["an unknown run item", {terminal: {run: {test: {command: "ls", cwd: "/"}}}}],
        ["sudo that is not true or false", {user: {sudo: "yes"}}],
        ["terminal.sudo", {terminal: {sudo: true}}],
        ["a boolean ssh", {terminal: {ssh: true}}],
        ["an unknown ssh item", {terminal: {ssh: {port: 22}}}],
        ["inheritContext that is not true or false", {terminal: {ssh: {inheritContext: "yes"}}}],
        ["authorizedKeys that is not an array", {terminal: {ssh: {authorizedKeys: ED25519_LINE}}}],
        ["an authorizedKeys item that is not a string", {terminal: {ssh: {authorizedKeys: [1]}}}],
        ["an authorizedKeys item without a key", {terminal: {ssh: {authorizedKeys: ["# comment only\n"]}}}],
        ["an authorizedKeys line that is not a public key", {terminal: {ssh: {authorizedKeys: [`${ED25519_LINE}\nnot a key`]}}}],
        ["an authorizedKeys key that was cut short", {terminal: {ssh: {authorizedKeys: [ED25519_LINE.replace(/.{8}( \S+)$/, "$1")]}}}],
        ["an authorizedKeys comment with a control character", {terminal: {ssh: {authorizedKeys: [`${ED25519_LINE}\x01`]}}}],
        ["a boolean exec", {terminal: {exec: true}}],
        ["an unknown exec item", {terminal: {exec: {shell: "bash"}}}],
        ["a Chrome variable that the container sets itself", {apps: {chrome: {env: {PATH: "/usr/bin"}}}}],
        ["a Chrome variable of the image's sway", {apps: {chrome: {env: {WAYLAND_DISPLAY: "wayland-0"}}}}],
        ["a Chrome variable that the image always has", {apps: {chrome: {env: {LANG: "ja_JP.UTF-8"}}}}],
        ["a Chrome variable that its start script sets", {apps: {chrome: {env: {DBUS_SESSION_BUS_ADDRESS: "unix:path=/tmp/bus"}}}}],
        ["a screen too large", {screen: {height: 100000}}],
        ["a number of screens below zero", {screen: {outputs: -1}}],
        ["a misspelled item in an image without a screen", {screen: {outputs: 0, widht: 1280}}],
        ["Chrome in an image without a screen", {screen: {outputs: 0}, apps: {chrome: {}}}],
        ["the desktop in an image without a screen", {screen: {outputs: 0}, apps: {desktop: {}}}],
        ["more screens than sway is placed for", {screen: {outputs: 9}}],
        ["a screen wider than its bound", {screen: {width: 1300, maxWidth: 1280}}],
        ["a bound that leaves the default size out", {screen: {maxWidth: 1024}}],
        ["a lower bound above the upper one", {screen: {width: 1280, minWidth: 1300, maxWidth: 1280}}],
        ["a lower bound of zero", {screen: {minHeight: 0}}],
        ["a bound with a fraction", {screen: {maxHeight: 1920.5}}],
        ["a background color by name", {screen: {bgColor: "blue"}}],
        ["a background color of three digits", {screen: {bgColor: "#9BF"}}],
    ]

    for (const [name, input] of refused) {
        it(`refuses ${name}`, () => {
            assert.throws(() => resolveConfig(input as WayuseBuild.Config, "wayuse.config.ts"), ConfigError)
        })
    }
})
