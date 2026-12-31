// Keeps the peers of a package.json on the version of the build, by the rule the image follows.
// Usage: node peer-ranges.ts <package.json>

import {readFileSync, writeFileSync} from "node:fs"
import {rangeOf} from "../src/build/npm-package.ts"
import {VERSION} from "../src/build/version.ts"

const [file] = process.argv.slice(2) as [string]

const text = readFileSync(file, "utf8")
const pkg = JSON.parse(text)

// "^0.12" does not take 0.12.0-beta.0, so a prerelease names itself.
const range = VERSION.includes("-") ? `^${VERSION}` : rangeOf(VERSION)

for (const name of Object.keys(pkg.peerDependencies)) pkg.peerDependencies[name] = range

const next = JSON.stringify(pkg, null, 2) + "\n"

// An unchanged file keeps its time, so make has nothing to rebuild.
if (next !== text) writeFileSync(file, next)
