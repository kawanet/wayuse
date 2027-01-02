import type {WayuseClient} from "wayuse"
import type {Format} from "../cli-format.ts"
import {type CLIIO, UsageError, printJson, soleOf, unknownCommand} from "../cli-io.ts"

// The chrome cookie commands, on the cookies of the page a tab shows. The tab is asked for only after the arguments hold.
export const runCookie = async (client: WayuseClient.Client, [action, name, ...extra]: string[], tabId: () => Promise<string>, format: Format | undefined, io: CLIIO): Promise<void> => {
    if (action === "list") {
        if (name != null) throw new UsageError("chrome cookie list takes no name")
        return printJson(io, await client.getChromeCookies(await tabId()))
    }

    if (action === "clear") {
        // Not passed over: "clear sid" would delete every cookie, where one was meant.
        if (name != null) throw new UsageError("chrome cookie clear takes no name")
        return printJson(io, await client.clearChromeCookies(await tabId()))
    }

    if (action !== "get" && action !== "delete") throw unknownCommand("chrome cookie", action)
    if (name == null || extra.length) throw new UsageError(`chrome cookie ${action} takes one name`)

    if (action === "delete") return printJson(io, await client.deleteChromeCookie(await tabId(), name))

    const cookies = await client.getChromeCookie(await tabId(), name)
    if (format === "json") return printJson(io, cookies)

    // The value alone, with no newline, for a shell to take as it is.
    const heading = `${name} names ${cookies.length} cookies; --format json prints them all`
    io.stdout.write(soleOf(cookies, heading, cookie => `${cookie.domain} ${cookie.path}`).value)
}
