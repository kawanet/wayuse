import {text} from "node:stream/consumers"
import {parseArgs} from "node:util"
import type {WayuseClient} from "wayuse"
import {clientOf} from "./cli-api.ts"
import {runCookie} from "./cli-chrome-cookie.ts"
import {type HoldValues, checkNotHeld, runHold} from "./cli-chrome-hold.ts"
import {type InspectValues, runInspect} from "./cli-chrome-inspect.ts"
import {CHROME_OPTIONS, checkChromeOptions} from "./cli-chrome-options.ts"
import {type Format, formatOf} from "./cli-format.ts"
import {type CLIIO, type CommandHandler, UsageError, pointOf, printJson, soleOf, unknownCommand, writeOutput} from "./cli-io.ts"
import {withEnvFiles} from "./cli-profile.ts"

type Client = WayuseClient.Client

interface ChromeValues extends InspectValues, HoldValues {
    format?: Format
    output?: string
    slot?: string
    size?: string
    height?: string
    selector?: string
    context?: string
    "new-window"?: boolean
    "hold-window"?: boolean
    wait?: string[]
    tab?: string
    button?: string
}

// Tabs have no order to pick a first by, so only a single one goes unnamed.
const tabIdOf = async (client: Client, id: string | undefined): Promise<string> => {
    if (id) return id
    const tabs = await client.getChromeTabs()
    return soleOf(tabs, `--tab must name one of ${tabs.length} tabs`, tab => `${tab.id} ${tab.target.url}`).id
}

// A string as it is, for a shell to take without quotes. A value without JSON, such as a bigint, is its description.
const textOf = ({value, description}: WayuseClient.ChromeEvaluateResult): string =>
    (typeof value === "string" ? value : JSON.stringify(value) ?? description ?? "")

const sizeOf = (size: string | undefined): {width?: number, height?: number} => {
    if (size == null) return {}
    const [, width, height] = /^(\d+)x(\d+)$/.exec(size) ?? []
    if (!width || !height) throw new UsageError(`--size takes <width>x<height>: ${size}`)
    return {width: Number(width), height: Number(height)}
}

const runChrome = async (client: Client, command: string | undefined, args: string[], values: ChromeValues, io: CLIIO): Promise<number | void> => {
    // A server that knows of no list still takes one alone.
    const wait = values.wait?.length === 1 ? values.wait[0] : values.wait
    if (command === "list") return printJson(io, await client.getChromeTabs())

    if (command === "open") {
        const [url] = args
        if (!url) throw new UsageError("chrome open takes a URL")
        const request = {url, slot: values.slot, ...sizeOf(values.size), context: values.context as WayuseClient.ChromeOpenRequest["context"], wait}
        if (values["hold-window"]) {
            if (values["new-window"]) throw new UsageError("--hold-window takes no --new-window")
            return runHold(client, request, values, io)
        }
        checkNotHeld(values)
        return printJson(io, await (values["new-window"] ? client.addChromeTab(request) : client.openChromeTab(request)))
    }

    if (command === "show") return printJson(io, await client.getChromeTab(await tabIdOf(client, values.tab), {wait}))

    if (command === "close") return printJson(io, await client.closeChromeTab(await tabIdOf(client, values.tab)))

    if (command === "capture") {
        return writeOutput(io, values.output, await client.captureChromeTab(await tabIdOf(client, values.tab), {height: values.height, selector: values.selector, wait}))
    }

    if (command === "html") return writeOutput(io, values.output, await client.captureChromeHtml(await tabIdOf(client, values.tab), {selector: values.selector, wait}))

    if (command === "click") {
        const {selector, button} = values
        const at = selector != null && !args.length ? {selector} : {...pointOf(args, "chrome click takes <x> <y>, or --selector"), selector}
        return printJson(io, await client.clickChromeTab(await tabIdOf(client, values.tab), {...at, button, wait}))
    }

    if (command === "eval") {
        // A lone "-" is no JavaScript, so it stands for STDIN: a script too long for a command line, or one that holds a secret.
        const expression = args[0] === "-" ? io.stdin && await text(io.stdin) : args[0]
        if (!expression) throw new UsageError("chrome eval takes an expression, or - for one on STDIN")
        const result = await client.evaluateChromeTab(await tabIdOf(client, values.tab), expression, {wait})
        return values.format === "text" ? void io.stdout.write(`${textOf(result)}\n`) : printJson(io, result)
    }

    if (command === "cookie") return runCookie(client, args, () => tabIdOf(client, values.tab), values.format, io)

    if (command === "inspect") {
        if (args.length) throw new UsageError("chrome inspect takes no argument, and --url chooses the requests")
        return runInspect(client, () => tabIdOf(client, values.tab), values, io)
    }

    throw unknownCommand("chrome", command)
}

/** The chrome commands, for an image that has Chrome. */
export const chromeCommand: CommandHandler = async (args, io) => {
    const {positionals: [command, ...rest], values} = parseArgs({args, allowPositionals: true, options: CHROME_OPTIONS})
    checkChromeOptions(command, values)
    io = withEnvFiles(io, values["env-file"])
    const client = clientOf(io)
    // The formats of chrome cookie differ by what follows it.
    const format = formatOf(["chrome", command, command === "cookie" && rest[0]].filter(Boolean).join(" "), values.format)
    return await runChrome(client, command, rest, {...values, format}, io) ?? 0
}
