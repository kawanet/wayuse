import type {WayuseBuild} from "@wayuse/build"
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
        const {inheritContext} = recordOf<WayuseBuild.SshConfig>(ssh, "config.terminal.ssh", ["inheritContext"])
        if (inheritContext != null && typeof inheritContext !== "boolean") throw new ConfigError("config.terminal.ssh.inheritContext must be true or false")
        terminal.ssh = inheritContext ? {inheritContext} : {}
    }
    return terminal.exec || terminal.run || terminal.ssh ? terminal : undefined
}
