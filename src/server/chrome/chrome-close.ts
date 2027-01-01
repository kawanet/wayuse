import type {WayuseClient} from "wayuse"
import {waitFor} from "../utils/wait-for.ts"
import {withCDP} from "./cdp.ts"
import {type ChromeDeps, type FindOptions, findChromeTab} from "./chrome-tab.ts"

/**
 * Closes the tab, and returns it as it was.
 */
export const closeChromeTab = async (deps: ChromeDeps, id: string, options?: FindOptions): Promise<WayuseClient.ChromeTab> => {
    const {cdpOrigin, contexts, locks, log} = deps

    const close = async (): Promise<WayuseClient.ChromeTab> => {
        const tab = await findChromeTab(deps, id, options)
        log(`close ${tab.id} ${tab.target.url}`)
        await withCDP(cdpOrigin, async cdp => {
            await cdp.send("Target.closeTarget", {targetId: tab.id})
            // closeTarget answers before the tab is gone, and the sweep must see the list without it.
            const closed = async () => !(await cdp.send<{targetInfos: {targetId: string}[]}>("Target.getTargets")).targetInfos.some(t => t.targetId === tab.id)
            await waitFor(closed, `Tab not closed: ${tab.id}`).catch(error => log(String(error)))
            await contexts.sweep(cdp)
        })
        return tab
    }

    // Closing the last tab closes its window, so it waits in that window's slot. A window opened by hand has no known slot.
    const slot = (await findChromeTab(deps, id, options)).sway?.output
    return slot ? locks.withSlot(slot, close) : close()
}
