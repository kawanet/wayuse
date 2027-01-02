import {readFile} from "node:fs/promises"
import {parseArgs} from "node:util"
import {pathFrom} from "../../utils/path-from.ts"
import {clientOf} from "../cli-api.ts"
import {type CommandHandler, UsageError, unknownCommand} from "../cli-io.ts"

/** The ssh-key commands: the public keys SSH lets into the container. */
export const sshKeyCommand: CommandHandler = async (args, io) => {
    const {positionals: [command, file, ...rest]} = parseArgs({args, allowPositionals: true, options: {}})
    if (command !== "add") throw unknownCommand("ssh-key", command)
    if (file == null || rest.length) throw new UsageError("ssh-key add takes one public key file")
    const client = clientOf(io)

    const key = await readFile(pathFrom(io.cwd, file), "utf8")
    // A private key file has such a line, and it would not leave this machine.
    if (/^-/m.test(key)) throw new UsageError(`ssh-key add takes an OpenSSH public key file: ${file}`)

    const {keytype, fingerprint, comment} = await client.addSshKey(key)
    io.stdout.write(`${[keytype, fingerprint, comment].filter(Boolean).join(" ")}\n`)
    return 0
}
