import type {WayuseClient} from "wayuse"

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

export const menuItems = (config: Pick<WayuseClient.Config, "apps" | "auth" | "console" | "terminal">, slots: {id: string}[], base: string): Group[] => {
    const screens: Item[] = [{title: "Screen Monitor", icon: "monitor", path: "monitor/"}]
    if (config.auth !== false) {
        for (const {id} of slots) {
            screens.push({title: id, icon: "screen", path: "vnc/#!?slot=" + encodeURIComponent(id), target: "vnc:" + base + id})
        }
    }
    const terminal = Object.entries(config.terminal?.run ?? {}).map(([id, {description}]) => ({
        title: description || id,
        id,
        icon: "shell",
        path: "terminal/?" + new URLSearchParams({run: id}),
        target: "_blank",
    }))
    const tools: Item[] = []
    if (config.console) tools.push({title: "API Tools", icon: "api", path: "api/"})
    if (config.apps.vscode) tools.push({title: "VS Code", icon: "code", path: "vscode/", target: "_blank"})
    if (config.apps.opencode) tools.push({title: "OpenCode", icon: "open", path: "opencode/", target: "_blank"})
    return [
        {name: "Screens", items: screens},
        {name: "Terminal", items: terminal},
        {name: "Tools", items: tools},
    ].filter(group => group.items.length)
}
