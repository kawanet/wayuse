// Which features of wayuse an image has. The build, the server, the CLI and the console ask here.

import type {WayuseClient} from "wayuse"

type Config = WayuseClient.Config
type Apps = Config["apps"]
type Terminal = NonNullable<Config["terminal"]>
type WithApp<K extends keyof Apps> = {apps: Required<Pick<Apps, K>>}
type WithTerminal<K extends keyof Terminal> = {terminal: Required<Pick<Terminal, K>>}

export const hasChrome = <T extends Partial<Config>>(config: T): config is T & WithApp<"chrome"> => config.apps?.chrome != null
export const hasOpencode = <T extends Partial<Config>>(config: T): config is T & WithApp<"opencode"> => config.apps?.opencode != null
export const hasRedir = <T extends Partial<Config>>(config: T): config is T & WithApp<"redir"> => config.apps?.redir != null
export const hasVscode = <T extends Partial<Config>>(config: T): config is T & WithApp<"vscode"> => config.apps?.vscode != null

export const hasExec = <T extends Partial<Config>>(config: T): config is T & WithTerminal<"exec"> => config.terminal?.exec != null
export const hasRun = <T extends Partial<Config>>(config: T): config is T & WithTerminal<"run"> => config.terminal?.run != null
export const hasSsh = <T extends Partial<Config>>(config: T): config is T & WithTerminal<"ssh"> => config.terminal?.ssh != null

export const hasApiTools = (config: Partial<Config>): boolean => config.console != null && config.console.apiTools !== false

// node-pty is what both of them run a command with.
export const needsPty = (config: Partial<Config>): boolean => hasExec(config) || hasRun(config)
