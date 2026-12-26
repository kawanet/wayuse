import {readFile} from "node:fs/promises"
import {parseArgs} from "node:util"
import {pathFrom} from "../utils/path-from.ts"
import {clientOf} from "./cli-api.ts"
import {type CommandHandler, ENV_FILE_OPTION, UsageError} from "./cli-io.ts"
import {withEnvFiles} from "./cli-profile.ts"

/** The ssh-key commands: the public keys SSH lets into the container. */
export const sshKeyCommand: CommandHandler = async (args, io) => {
    const {positionals: [command, file, ...rest], values} = parseArgs({args, allowPositionals: true, options: ENV_FILE_OPTION})
    if (command !== "add") throw new UsageError(`unknown command: ssh-key ${command ?? ""}`)
    if (file == null || rest.length) throw new UsageError("ssh-key add takes one public key file")
    const client = clientOf(withEnvFiles(io, values["env-file"]))

    const key = await readFile(pathFrom(io.cwd, file), "utf8")
    // A private key file has such a line, and it would not leave this machine.
    if (/^-/m.test(key)) throw new UsageError(`ssh-key add takes an OpenSSH public key file: ${file}`)

    const {keytype, fingerprint, comment} = await client.addSshKey(key)
    io.stdout.write(`${[keytype, fingerprint, comment].filter(Boolean).join(" ")}\n`)
    return 0
}
