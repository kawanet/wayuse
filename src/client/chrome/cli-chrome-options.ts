import {UsageError} from "../cli-io.ts"

export const CHROME_OPTIONS = {
    format: {type: "string"},
    output: {type: "string", short: "o"},
    dir: {type: "string", short: "d"},
    slot: {type: "string"},
    size: {type: "string"},
    height: {type: "string"},
    selector: {type: "string"},
    context: {type: "string"},
    replace: {type: "boolean"},
    detach: {type: "boolean"},
    device: {type: "string"},
    wait: {type: "string", multiple: true},
    tab: {type: "string"},
    button: {type: "string"},
    "max-time": {type: "string"},
    "max-count": {type: "string"},
    url: {type: "string", multiple: true},
    header: {type: "string", multiple: true},
    query: {type: "string", multiple: true},
    req: {type: "string", multiple: true},
    res: {type: "string", multiple: true},
} as const

type Option = keyof typeof CHROME_OPTIONS

// The options of each command, besides those of every command.
const TAKES = new Map<string | undefined, Option[]>(Object.entries({
    list: [],
    open: ["slot", "size", "context", "replace", "detach", "tab", "device", "max-time", "wait"],
    show: ["tab", "wait"],
    close: ["tab"],
    capture: ["tab", "output", "height", "selector", "wait"],
    html: ["tab", "output", "selector", "wait"],
    click: ["tab", "selector", "button", "wait"],
    eval: ["tab", "wait"],
    cookie: ["tab"],
    inspect: ["tab", "max-time", "max-count", "url", "header", "query", "req", "res", "dir"],
} satisfies Record<string, Option[]>))

/** Refuses an option of another command, which would otherwise do nothing and say nothing. */
export const checkChromeOptions = (command: string | undefined, values: Partial<Record<Option, unknown>>): void => {
    const takes = TAKES.get(command)
    if (!takes) return
    // The formats are checked by the command too, and elsewhere.
    const known: Option[] = ["format", ...takes]
    const other = (Object.keys(values) as Option[]).find(name => !known.includes(name))
    if (other) throw new UsageError(`chrome ${command} takes no --${other}`)
}

export const numberOf = (value: string | undefined, usage: string): number | undefined => {
    if (value == null) return
    // Of more digits, a number may be Infinity, which JSON does not have.
    if (!/^\d{1,15}$/.test(value)) throw new UsageError(`${usage}: ${value}`)
    return Number(value)
}
