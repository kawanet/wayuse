import type {WayuseClient} from "wayuse"
import {hasApiTools, hasOpencode, hasRun, hasScreen, hasVscode} from "../config/features.ts"

export interface Item {
    title: string
    icon: string
    path: string
    target?: string
    id?: string
}

interface Group {
    name: string
    items: Item[]
}

export const menuItems = (config: Pick<WayuseClient.Config, "apps" | "console" | "screen" | "terminal">, slots: {id: string}[], base: string): Group[] => {
    const desktop: Item[] = []
    if (hasScreen(config)) {
        desktop.push({title: "Screen Monitor", icon: "monitor", path: "monitor/"})
        for (const {id} of slots) {
            desktop.push({title: id, icon: "screen", path: "desktop/#!?slot=" + encodeURIComponent(id), target: "vnc:" + base + id})
        }
    }
    const terminal = Object.entries(hasRun(config) ? config.terminal.run : {}).map(([id, {description}]) => ({
        title: description || id,
        id,
        icon: "shell",
        path: "terminal/?" + new URLSearchParams({run: id}),
        target: "_blank",
    }))
    const tools: Item[] = []
    if (hasApiTools(config)) tools.push({title: "API Tools", icon: "api", path: "api/"})
    if (hasVscode(config)) tools.push({title: "VS Code", icon: "code", path: "vscode/", target: "_blank"})
    if (hasOpencode(config)) tools.push({title: "OpenCode", icon: "open", path: "opencode/", target: "_blank"})
    return [
        {name: "Desktop", items: desktop},
        {name: "Terminal", items: terminal},
        {name: "Tools", items: tools},
    ].filter(group => group.items.length)
}
