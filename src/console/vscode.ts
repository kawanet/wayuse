// The way into VS Code, with its connection token.

import {showEntry} from "./app-entry.ts"
import {tokenLinkOf} from "./console-util.ts"

showEntry({page: "vscode", secretOf: async client => (await client.getVscodeToken()).token, linkOf: tokenLinkOf})
