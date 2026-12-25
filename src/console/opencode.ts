// The way into opencode, with a code that works once.

import {showEntry} from "./app-entry.ts"
import {pairingLinkOf} from "./console-util.ts"

showEntry({page: "opencode", secretOf: async client => (await client.pairOpencode()).code, linkOf: pairingLinkOf})
