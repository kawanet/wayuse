import type {WayuseBuild} from "@wayuse/build"
import {sshKeyLineOf, sshKeyLinesOf} from "../../terminal/ssh-keys.ts"
import {ConfigError, isRecord, recordOf} from "./config-check.ts"

const runOf = (name: string, value: unknown): WayuseBuild.RunConfig => {
    const path = `config.terminal.run.${name}`
    if (!name.trim() || /[\x00-\x1f\x7f]/.test(name)) throw new ConfigError("config.terminal.run needs a printable name")
    const {command, description} = recordOf<WayuseBuild.RunConfig>(value, path, ["command", "description"])
    if (typeof command !== "string" || !command.trim() || command.includes("\0")) throw new ConfigError(`${path}.command must be a non-empty command`)
    if (description == null) return {command}
    if (typeof description !== "string" || /[\x00-\x1f\x7f]/.test(description)) throw new ConfigError(`${path}.description must be a line of text`)
    return {command, description}
}

// A line that is no key may be a private key, so an error never shows it.
const authorizedKeysOf = (value: unknown): string[] => {
    const path = "config.terminal.ssh.authorizedKeys"
    if (value == null) return []
    if (!Array.isArray(value)) throw new ConfigError(`${path} must be an array of strings`)
    return value.flatMap((text, i) => {
        if (typeof text !== "string") throw new ConfigError(`${path}[${i}] must be a string`)
        const lines = sshKeyLinesOf(text).map(line => line.trim())
        if (!lines.length) throw new ConfigError(`${path}[${i}] has no public key`)
        for (const line of lines) {
            const key = sshKeyLineOf(line)
            if (!key || /[\x00-\x1f\x7f]/.test(key.comment)) throw new ConfigError(`${path}[${i}] has a line that is not an OpenSSH public key`)
        }
        return lines
    })
}

export const terminalOf = (value: unknown): WayuseBuild.TerminalConfig | undefined => {
    const {exec, run, ssh} = recordOf<WayuseBuild.TerminalConfig>(value, "config.terminal", ["exec", "run", "ssh"])
    const terminal: WayuseBuild.TerminalConfig = {}
    if (exec != null) {
        recordOf(exec, "config.terminal.exec", [])
        terminal.exec = {}
    }
    if (run != null) {
        if (!isRecord(run)) throw new ConfigError("config.terminal.run must be an object")
        const entries = Object.entries(run)
        if (entries.length) terminal.run = Object.fromEntries(entries.map(([name, item]) => [name, runOf(name, item)]))
    }
    if (ssh != null) {
        const {inheritContext, authorizedKeys} = recordOf<WayuseBuild.SshConfig>(ssh, "config.terminal.ssh", ["inheritContext", "authorizedKeys"])
        if (inheritContext != null && typeof inheritContext !== "boolean") throw new ConfigError("config.terminal.ssh.inheritContext must be true or false")
        const keys = authorizedKeysOf(authorizedKeys)
        terminal.ssh = {...(inheritContext && {inheritContext}), ...(keys.length > 0 && {authorizedKeys: keys})}
    }
    return terminal.exec || terminal.run || terminal.ssh ? terminal : undefined
}
