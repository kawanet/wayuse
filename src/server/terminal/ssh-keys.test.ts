import assert from "node:assert/strict"
import {describe, it} from "node:test"
import {sshKeyLineOf, sshKeyLinesOf} from "./ssh-keys.ts"

const TITLE = "server/terminal/ssh-keys.test.ts"

// Made for this test alone. The fingerprints are those ssh-keygen -l prints.
const ED25519 = "AAAAC3NzaC1lZDI1NTE5AAAAIFcEtQqrXlsR6in9o66hI9NPapd4UF2IPynP6vy317Ce"
const ED25519_FINGERPRINT = "SHA256:LMDkqm4Tuq46jeD/hpJR4aadCQxwEgAf6eq2kB9bfkc"
const ECDSA = "AAAAE2VjZHNhLXNoYTItbmlzdHAyNTYAAAAIbmlzdHAyNTYAAABBBIp/XSEuRXRUL/cANp45jtHY4wtBQ6VnKb7yTmP/lhYCmc0BA5AaxpWiE1ZSWbgmz7NmZouIcN7PaZxCzeEniCk="
const ECDSA_FINGERPRINT = "SHA256:LY7s3gx9neEDRl3GhCEND/seKbEpHCuiiDtdDrtf6ak"
const RSA = "AAAAB3NzaC1yc2EAAAADAQABAAABAQCzw6wzoCTuHvzhqA6oKGprxiA9mQiggl90uyfF53nt+WVFmP46//qkdhB8bUn+Oqt4qdkORuF3VsaSWsEUrcboBUeycvM3xMg60Fecv+I6PMQD6znyWd0EY9g4JkgrNs3fd32ivyNzorLIIcGQisx8ZwRfYSLfbNCEHqcvqpWFRrukvA31oUIkkFUE4XvOlBxOqmOCjssIRVu8NuXaDByt3X/V6q+MMPNSkJcuuAb6UKxb5QsO2uBzU07se0SZiDGACJddlmT5pSJRzsam6ibmieoKB2YtJ3g6zYEVcDqveqyblGjzoYlWAfXDm8bLcNf+rggjItMwk+0K4oriu98J"
const RSA_FINGERPRINT = "SHA256:A1MDmQtQ5jyytijaMLjnok4Je/9yI9z/NjLQJlHBFIU"

describe(TITLE, () => {
    it("reads the type, the comment and the fingerprint of a public key", () => {
        assert.deepEqual(sshKeyLineOf(`ssh-ed25519 ${ED25519} demo key`), {options: "", keytype: "ssh-ed25519", key: ED25519, comment: "demo key", fingerprint: ED25519_FINGERPRINT})
        assert.deepEqual(sshKeyLineOf(`ecdsa-sha2-nistp256 ${ECDSA} second`), {options: "", keytype: "ecdsa-sha2-nistp256", key: ECDSA, comment: "second", fingerprint: ECDSA_FINGERPRINT})
        assert.deepEqual(sshKeyLineOf(`ssh-rsa ${RSA} third`), {options: "", keytype: "ssh-rsa", key: RSA, comment: "third", fingerprint: RSA_FINGERPRINT})
    })

    it("reads a key with no comment, and one between tabs and spaces", () => {
        assert.equal(sshKeyLineOf(`ssh-ed25519 ${ED25519}`)?.comment, "")
        assert.deepEqual(sshKeyLineOf(`  ssh-ed25519\t${ED25519}   two  spaces  `), {options: "", keytype: "ssh-ed25519", key: ED25519, comment: "two  spaces", fingerprint: ED25519_FINGERPRINT})
    })

    it("keeps what stands before the key type as the options", () => {
        const line = `command="echo ssh-rsa AAAA",no-pty ssh-ed25519 ${ED25519} PRIVATE KEY of nobody`
        assert.deepEqual(sshKeyLineOf(line), {options: `command="echo ssh-rsa AAAA",no-pty`, keytype: "ssh-ed25519", key: ED25519, comment: "PRIVATE KEY of nobody", fingerprint: ED25519_FINGERPRINT})
    })

    it("finds no key in a line that is not one", () => {
        const lines = [
            "",
            "# ssh-ed25519",
            "ssh-ed25519",
            `ssh-ed25519${ED25519}`,
            `ssh-rsa ${ED25519}`,
            `ssh-ed25519 ${ED25519.slice(0, -1)}`,
            `ssh-ed25519 ${ED25519.slice(0, -4)}`,
            "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5",
            `ssh-rsa ${RSA.slice(0, -4)}`,
            `ssh-ed25519 ${ED25519}=`,
            "ssh-ed25519 AAAA",
            "-----BEGIN OPENSSH PRIVATE KEY-----",
            "b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAAMwAAAAtzc2gtZW",
            "PuTTY-User-Key-File-3: ssh-ed25519",
        ]
        for (const line of lines) assert.equal(sshKeyLineOf(line), undefined, line)
    })

    it("leaves out the empty lines and the comments of a file", () => {
        const text = `# mine\n\nssh-ed25519 ${ED25519} one\r\n  \n  # theirs\necdsa-sha2-nistp256 ${ECDSA} two\n`
        assert.deepEqual(sshKeyLinesOf(text), [`ssh-ed25519 ${ED25519} one`, `ecdsa-sha2-nistp256 ${ECDSA} two`])
        assert.deepEqual(sshKeyLinesOf(""), [])
        assert.deepEqual(sshKeyLinesOf("\n# only a comment\n"), [])
    })
})
