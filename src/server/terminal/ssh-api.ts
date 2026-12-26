import {Hono} from "hono"
import {appendFile, mkdir, readFile} from "node:fs/promises"
import {join} from "node:path"
import type {WayuseClient} from "wayuse"
import {hasSsh} from "../../config/features.ts"
import {sshKeyLineOf, sshKeyLinesOf} from "../../terminal/ssh-keys.ts"
import type {ServerDeps} from "../deps.ts"
import {HttpError} from "../http-error.ts"
import {createSerializer} from "../utils/serialize.ts"

/**
 * The routes of /ssh/: the public keys sshd lets in.
 */
export const createSshApp = (deps: ServerDeps): Hono => {
    const app = new Hono()
    if (!hasSsh(deps.config)) return app

    const dir = join(deps.homeDir, ".ssh")
    const file = join(dir, "authorized_keys")
    // Two requests with one key would both find it missing, and both add it.
    const serialize = createSerializer()

    // The state of the file is in the way, which is not a failure of this server.
    const refuse = (verb: string) => (error: NodeJS.ErrnoException): never => {
        throw new HttpError(409, `Cannot ${verb} authorized_keys: ${error.code ?? error}`)
    }

    app.post("/ssh/authorized_keys", async c => {
        // Without tokens, anyone could let a key of their own in.
        if (deps.config.auth === false) throw new HttpError(404, "Not available with auth: false")

        const {key} = ((await c.req.json().catch(() => undefined)) ?? {}) as {key?: unknown}
        if (typeof key !== "string") throw new HttpError(400, `Invalid key: ${JSON.stringify(key)}`)
        const lines = sshKeyLinesOf(key)
        if (lines.length !== 1) throw new HttpError(400, `Expected one public key, found ${lines.length}`)
        const added = sshKeyLineOf(lines[0]!)
        if (!added || /[\x00-\x1f\x7f]/.test(added.comment)) throw new HttpError(400, "Not an OpenSSH public key")
        if (added.options) throw new HttpError(400, "Options before the key type are not accepted")

        const {keytype, comment, fingerprint} = added
        await serialize(async () => {
            // Only a file that is not there yet is empty. One that cannot be read is left as it is.
            const text = await readFile(file, "utf8").catch((error: NodeJS.ErrnoException) => {
                if (error.code !== "ENOENT") refuse("read")(error)
                return ""
            })
            if (sshKeyLinesOf(text).some(line => sshKeyLineOf(line)?.fingerprint === fingerprint)) throw new HttpError(409, `Already added: ${fingerprint}`)

            // The modes OpenSSH asks for. A file that ends without a line break would join two keys.
            await mkdir(dir, {recursive: true, mode: 0o700}).catch(refuse("write"))
            const line = [keytype, added.key, comment].filter(Boolean).join(" ")
            await appendFile(file, `${text && !text.endsWith("\n") ? "\n" : ""}${line}\n`, {mode: 0o600}).catch(refuse("write"))
        })
        return c.json({keytype, fingerprint, comment} satisfies WayuseClient.SshKey, 201)
    })

    return app
}
