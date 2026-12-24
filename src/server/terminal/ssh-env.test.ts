import assert from "node:assert/strict"
import {describe, it} from "node:test"
import {sshSetEnvOf} from "./ssh-env.ts"

const TITLE = "server/terminal/ssh-env.test.ts"

describe(TITLE, () => {
    it("quotes every value, so spaces, quotes and backslashes arrive as they are", () => {
        assert.equal(sshSetEnvOf({PATH: "/a:/b"}), 'PATH="/a:/b"')
        assert.equal(sshSetEnvOf({A: "a b  c", B: ""}), 'A="a b  c" B=""')
        assert.equal(sshSetEnvOf({A: 'say "hi"'}), 'A="say \\"hi\\""')
        assert.equal(sshSetEnvOf({A: "back\\slash $HOME #x"}), 'A="back\\\\slash $HOME #x"')
    })

    it("leaves out TERM and the agent socket, which the SSH client sets", () => {
        assert.equal(sshSetEnvOf({TERM: "xterm", SSH_AUTH_SOCK: "/tmp/agent.sock", LANG: "C.UTF-8"}), 'LANG="C.UTF-8"')
    })

    it("leaves out what a SetEnv option cannot carry", () => {
        assert.equal(sshSetEnvOf({"BAD-NAME": "x", "1ST": "x", LINES: "a\nb", RETURN: "a\rb", MISSING: undefined, OK: "x"}), 'OK="x"')
    })
})
