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

export const terminalOf = (value: unknown): WayuseBuild.TerminalConfig => {
    const terminal = recordOf<WayuseBuild.TerminalConfig>(value, "config.terminal", ["run"])
    if (terminal.run == null) return {}
    if (!isRecord(terminal.run)) throw new ConfigError("config.terminal.run must be an object")
    const run = Object.fromEntries(Object.entries(terminal.run).map(([name, item]) => [name, runOf(name, item)]))
    return {run}
}
