// The lines of authorized_keys, read without OpenSSH.

import {createHash} from "node:crypto"

/** The key file that the build writes from terminal.ssh.authorizedKeys. */
export const BUILT_KEYS_FILE = "/opt/wayuse/config/authorized_keys"

/** A key file that the container may be given, such as by a mount. */
export const GIVEN_KEYS_FILE = "/etc/xdg/wayuse/ssh/authorized_keys"

export interface SshKeyLine {
    /** What stands before the key type, such as command="...". Not interpreted. */
    options: string
    keytype: string
    /** The key itself, in base64. */
    key: string
    comment: string
    /** As ssh-keygen -l prints it. */
    fingerprint: string
}

const CANDIDATE = /(?:^|[ \t])((?:ssh|ecdsa|sk)-[A-Za-z0-9@.-]+)[ \t]+([A-Za-z0-9+/]+={0,2})(?=[ \t]|$)/g

// A key is a row of parts, each a length and that many bytes. One that was cut does not end with a part.
const partsOf = (blob: Buffer): Buffer[] => {
    const parts: Buffer[] = []
    let at = 0
    while (at + 4 <= blob.length) {
        const end = at + 4 + blob.readUInt32BE(at)
        parts.push(blob.subarray(at + 4, end))
        at = end
    }
    return at === blob.length ? parts : []
}

// The first part is the name of the key's own type, and the key follows it.
const blobOf = (keytype: string, key: string): Buffer | undefined => {
    const blob = Buffer.from(key, "base64")
    if (blob.toString("base64") !== key) return
    const parts = partsOf(blob)
    if (parts.length > 1 && parts[0]!.toString("latin1") === keytype) return blob
}

/** The lines that may hold a key: neither empty nor a comment. */
export const sshKeyLinesOf = (text: string): string[] => text.split(/\r?\n/).filter(line => line.trim() && !line.trimStart().startsWith("#"))

/** One line of authorized_keys or of a public key file. */
export const sshKeyLineOf = (line: string): SshKeyLine | undefined => {
    for (const match of line.matchAll(CANDIDATE)) {
        const [found, keytype, key] = match as unknown as [string, string, string]
        const blob = blobOf(keytype, key)
        if (!blob) continue
        const fingerprint = `SHA256:${createHash("sha256").update(blob).digest("base64").replace(/=+$/, "")}`
        const options = line.slice(0, match.index).trim()
        const comment = line.slice(match.index + found.length).trim()
        return {options, keytype, key, comment, fingerprint}
    }
}
