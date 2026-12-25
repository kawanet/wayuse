// The lines of authorized_keys, read without OpenSSH.

import {createHash} from "node:crypto"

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

// The key begins with the name of its own type, which a text that only looks like base64 would not.
const blobOf = (keytype: string, key: string): Buffer | undefined => {
    const blob = Buffer.from(key, "base64")
    if (blob.toString("base64") !== key || blob.length < 4) return
    const name = blob.subarray(4, 4 + blob.readUInt32BE(0))
    if (name.toString("latin1") === keytype) return blob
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
