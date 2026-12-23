// The way into opencode: gets a code that signs this browser in there, and goes on with it.

import {$, BASE, createConsoleClient} from "./console-client.ts"
import {opencodeUrlOf} from "./console-util.ts"

const start = async (): Promise<void> => {
    const {code} = await createConsoleClient().pairOpencode()
    // Not kept in the history, where Back would lead here and on to opencode again.
    location.replace(opencodeUrlOf(BASE, location.search, code))
}

start().catch(error => {
    $("message").textContent = (error as Error).message
    $("message").hidden = false
})
