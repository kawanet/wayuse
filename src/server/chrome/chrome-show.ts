import {openChromeTab, type UseTab} from "./chrome-open.ts"
import type {OpenRequest} from "./chrome-request.ts"
import {reuseChromeTab} from "./chrome-reuse.ts"
import type {ChromeDeps} from "./chrome-tab.ts"

/**
 * Shows the URL in the tab of the name if there is one, and in a new window otherwise. Returns the id of the tab.
 */
export const showChromeTab = async (deps: ChromeDeps, request: OpenRequest, use?: UseTab): Promise<string> => {
    const {opened, withName} = deps
    const name = request.tab
    if (!name) return openChromeTab(deps, request, use)

    // One at a time, or two requests of a new name would open a tab each.
    return withName(name, async () => {
        const tab = opened.named(name)
        if (tab) return reuseChromeTab(deps, request, tab, use)

        // Named only once the page has come: whoever waits for the name then finds the page there.
        const id = await openChromeTab(deps, request, use)
        const added = opened.get(id)
        if (added) added.name = name
        return id
    })
}
