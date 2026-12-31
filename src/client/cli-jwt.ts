import {parseArgs} from "node:util"
import {loginUrlOf} from "../console/console-util.ts"
import {DEFAULT_AUDIENCE} from "../jwt/jwt-format.ts"
import {generateKeyPair, publicKeyOf, signJwt} from "../jwt/jwt-sign.ts"
import {DEFAULT_URL} from "./cli-api.ts"
import {type Format, formatOf} from "./cli-format.ts"
import {type CommandHandler, EXIT_FAILURE, type Env, UsageError, jsonOf, unknownCommand, writeOutput} from "./cli-io.ts"

const OPTIONS = {
    output: {type: "string", short: "o"},
    sub: {type: "string"},
    aud: {type: "string"},
    claim: {type: "string", multiple: true},
    format: {type: "string"},
} as const

// The private key comes by the environment alone: an argument would show in `ps` and in the shell's history.
const privateKeyOf = (env: Env): string => {
    const key = env.WAYUSE_JWT_PRIVATE_KEY
    if (!key) throw new UsageError("WAYUSE_JWT_PRIVATE_KEY is not set")
    return key
}

// `--claim admin` is a flag set to true, `--claim name=value` a string.
const claimsOf = (items: string[]): Record<string, unknown> => {
    const claims: Record<string, unknown> = {}
    for (const item of items) {
        const at = item.indexOf("=")
        const name = at < 0 ? item : item.slice(0, at)
        if (!name) throw new UsageError(`--claim takes <name>[=<value>]: ${item}`)
        claims[name] = at < 0 ? true : item.slice(at + 1)
    }
    return claims
}

const runJwt = (command: string | undefined, {sub, aud, claim, format}: {sub?: string, aud?: string, claim?: string[], format?: Format}, env: Env): string => {
    if (command === "keygen") {
        const pair = generateKeyPair()
        if (format === "json") return jsonOf(pair)
        return `WAYUSE_JWT_PRIVATE_KEY=${pair.privateKey}\nWAYUSE_JWT_PUBLIC_KEY=${pair.publicKey}\n`
    }

    if (command === "public-key") {
        const publicKey = publicKeyOf(privateKeyOf(env))
        if (format === "json") return jsonOf(publicKey)
        if (format === "text") return `${publicKey}\n`
        return `WAYUSE_JWT_PUBLIC_KEY=${publicKey}\n`
    }

    if (command === "sign") {
        if (!sub) throw new UsageError("--sub is required")
        // No server takes an empty audience, so a token for one would be refused everywhere.
        if (aud === "") throw new UsageError("--aud must not be empty")
        const jwt = signJwt({...claimsOf(claim ?? []), aud: aud ?? DEFAULT_AUDIENCE, sub}, privateKeyOf(env))
        if (format === "json") return jsonOf(jwt)
        if (format === "env") return `WAYUSE_JWT=${jwt}\n`
        // The server is not asked, so the link is made for an image without the console too.
        if (format === "url") return `${loginUrlOf(env.WAYUSE_URL || DEFAULT_URL, jwt)}\n`
        return `${jwt}\n`
    }

    throw unknownCommand("jwt", command)
}

/** The jwt commands, which need the keys and never the server. */
export const jwtCommand: CommandHandler = async (args, io) => {
    const {positionals: [command], values} = parseArgs({args, allowPositionals: true, options: OPTIONS})
    if (values.output === "") throw new UsageError("--output requires a file name or -")
    const {env} = io
    const format = formatOf(["jwt", command].filter(Boolean).join(" "), values.format)
    const data = runJwt(command, {...values, format}, env)
    try {
        await writeOutput(io, values.output, data, command === "public-key" ? 0o644 : 0o600)
    } catch (error) {
        if (!(error instanceof Error && "syscall" in error)) throw error
        io.stderr.write(error.message + "\n")
        return EXIT_FAILURE
    }
    return 0
}
