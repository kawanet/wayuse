import {EN} from "html-ele"
import {chmod, copyFile, cp, mkdir, readFile, readdir, rm, writeFile} from "node:fs/promises"
import {dirname, join, relative} from "node:path"
import {fileURLToPath} from "node:url"
import {minify} from "terser"
import type {ImageConfig} from "../terminal/image-config.ts"
import {BUILT_KEYS_FILE} from "../terminal/ssh-keys.ts"
import {chromeStartOf, opencodeStartOf, redirStartOf, vscodeStartOf} from "./app-start-scripts.ts"
import type {BuildOptions} from "./build-options.ts"
import {composeOf} from "./compose.ts"
import {DEFAULT_VARS} from "./config/config-console.ts"
import {devcontainerOf} from "./devcontainer.ts"
import {dockerBuildOf, dockerRunOf} from "./docker-scripts.ts"
import {dockerfileOf} from "./dockerfile.ts"
import {npmPackageOf} from "./npm-package.ts"
import {sshHostKeyOf, swayStartOf, wayvncStartOf} from "./start-scripts.ts"
import {SWAY_CONFIG, swayConfigOf} from "./sway-config.ts"
import {TERSER, bundleVendor} from "./vendor.ts"

type Resolved = ImageConfig

// Resolved by name, so the sources under test and the built copy find the same assets.
const assetsRoot = (): string => fileURLToPath(new URL("../assets/", import.meta.resolve("@wayuse/build")))

// The console's scripts are built from src/console/, beside this package's own file.
const consoleScripts = (): string => fileURLToPath(new URL("./console/", import.meta.resolve("@wayuse/build")))

// Where the image has what the server serves, and the console in it, laid out as its URLs are.
const HTDOCS = "rootfs/opt/wayuse/htdocs"
const CONSOLE = `${HTDOCS}/console`

// One script per process the container keeps running. container-start.sh starts what it finds here.
const SERVICE = "rootfs/opt/wayuse/service.d"

// The directory of the image that is this package's alone. A build writes it anew.
const OWNED = "rootfs/opt/wayuse"

// Chrome reads every file beside it, so the file is in a directory that is not this package's alone.
const POLICIES = "rootfs/etc/opt/chrome/policies/managed/wayuse.json"

/**
 * The generated files by their path in the build directory. rootfs/ mirrors the image's file system.
 */
export const generatedFilesOf = (config: Resolved, options: BuildOptions = {}): Record<string, string> => {
    const files: Record<string, string> = {
        "Dockerfile": dockerfileOf(config, options),
        "rootfs/opt/wayuse/wayuse.config.json": JSON.stringify(config, null, 2) + "\n",
        [`rootfs${SWAY_CONFIG}`]: swayConfigOf(config),
        "rootfs/opt/wayuse/package.json": npmPackageOf(config),
        [`${SERVICE}/sway-start.sh`]: swayStartOf(config),
        [`${SERVICE}/wayvnc-start.sh`]: wayvncStartOf(config),
    }

    // One runner starts the container, and the files of the other would be ones that nothing runs.
    const runner = options.runner ?? "compose"
    if (runner === "compose") files["compose.yml"] = composeOf(config, options)
    if (runner === "sh") {
        files["docker-build.sh"] = dockerBuildOf(config, options)
        files["docker-run.sh"] = dockerRunOf(config, options)
    }
    if (runner === "devcontainer") files["devcontainer.json"] = devcontainerOf(config, options)

    // assets/ cannot hold it. npm pack leaves out a directory with a .gitignore in it.
    files[`${OWNED}/.gitignore`] = "# A build writes this directory anew, so git keeps none of it.\n*\n"

    // The entry reads it before it has a token, which the API would ask for.
    if (config.console) files[`${CONSOLE}/config.json`] = JSON.stringify(config.console, null, 2) + "\n"

    if (config.terminal?.ssh) files[`${OWNED}/prestart.d/ssh-host-key.sh`] = sshHostKeyOf(config)
    const keys = config.terminal?.ssh?.authorizedKeys
    if (keys) files[`rootfs${BUILT_KEYS_FILE}`] = keys.join("\n") + "\n"

    const {chrome, opencode, redir, vscode} = config.apps
    if (chrome) files[`${SERVICE}/chrome-start.sh`] = chromeStartOf(config)
    // One file holds every policy. Chrome does not say which wins when two files name the same one.
    if (chrome) files[POLICIES] = JSON.stringify(chrome.policies, null, 2) + "\n"
    if (opencode) files[`${SERVICE}/opencode-start.sh`] = opencodeStartOf(config)
    if (redir) files[`${SERVICE}/redir-start.sh`] = redirStartOf(config)
    if (vscode) files[`${SERVICE}/vscode-start.sh`] = vscodeStartOf(config)

    return files
}

// The packages of others that the console's pages load, each as one file under vendor/. xterm.js is named by its own build for the browser.
const VENDORS: [string, string, boolean][] = [
    ["@novnc/novnc", "novnc.js", true],
    ["html-ele", "html-ele.js", true],
    // The packages build these small for the browser already, so terser is off.
    ["@xterm/xterm/lib/xterm.mjs", "xterm.js", false],
    ["@xterm/addon-fit/lib/addon-fit.mjs", "xterm-addon-fit.js", false],
]

// The files of others that the pages load as they are.
const VENDOR_FILES: [string, string][] = [["@xterm/xterm/css/xterm.css", "xterm.css"]]

// A script of the console's own is made small one file at a time, so its imports stay as they are.
const minifyScript = async (code: string): Promise<string> => (await minify(code, {...TERSER, module: true})).code ?? code

// A page of assets/ has {{name}} where a value of console.vars goes. The value is text, so it is escaped.
const fillVars = async (dir: string, vars: Record<string, string>): Promise<void> => {
    for (const name of await readdir(dir, {recursive: true})) {
        if (!name.endsWith(".html")) continue
        const file = join(dir, name)
        const html = (await readFile(file, "utf8")).replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
            if (vars[key] == null) throw new Error(`${name} has {{${key}}}, which has no value`)
            return String(EN`${vars[key]}`)
        })
        await writeFile(file, html)
    }
}

/**
 * Writes the console into the build directory, and returns the paths of what it generated.
 */
const writeConsole = async (outdir: string, options: BuildOptions): Promise<string[]> => {
    const paths: string[] = []
    const small = options.terser ?? true

    await fillVars(join(outdir, HTDOCS), options.vars ?? DEFAULT_VARS)

    // The pages are already there, written by hand in assets/. Their scripts join them.
    await mkdir(join(outdir, CONSOLE, "js"), {recursive: true})
    for (const name of (await readdir(consoleScripts())).sort()) {
        const script = `${CONSOLE}/js/${name}`
        const code = await readFile(join(consoleScripts(), name), "utf8")
        await writeFile(join(outdir, script), small ? await minifyScript(code) : code)
        paths.push(script)
    }

    // Made here and never shipped in a wayuse package: each comes from its own package, under its own license.
    for (const [name, file, terser] of VENDORS) {
        const vendor = `${CONSOLE}/vendor/${file}`
        await bundleVendor(name, join(outdir, vendor), small && terser)
        paths.push(vendor)
    }

    for (const [name, file] of VENDOR_FILES) {
        const vendor = `${CONSOLE}/vendor/${file}`
        await copyFile(fileURLToPath(import.meta.resolve(name)), join(outdir, vendor))
        paths.push(vendor)
    }

    return paths
}

// Every file under the directory, by its path from there.
const filesUnder = async (dir: string): Promise<string[]> =>
    (await readdir(dir, {recursive: true, withFileTypes: true})).filter(entry => entry.isFile()).map(entry => relative(dir, join(entry.parentPath, entry.name)))

/**
 * Writes the build directory and returns the paths of the files it wrote.
 * The directory may be one that has other files, which are neither removed nor read.
 */
export const writeBuildDir = async (config: Resolved, outdir: string, options: BuildOptions = {}): Promise<string[]> => {
    // A file an earlier configuration generated must not linger and reach the image.
    await rm(join(outdir, OWNED), {recursive: true, force: true})
    await cp(assetsRoot(), outdir, {recursive: true})
    // Listed with the generated files, as the next build writes over these too.
    const copied = await filesUnder(assetsRoot())

    // An image without the console keeps the directory the server serves, with nothing of the console in it.
    if (!config.console) {
        await rm(join(outdir, HTDOCS), {recursive: true})
        await mkdir(join(outdir, HTDOCS))
    }

    const files = generatedFilesOf(config, options)

    for (const [path, content] of Object.entries(files)) {
        const file = join(outdir, path)
        await mkdir(dirname(file), {recursive: true})
        // Written anew, so that a link there is not written through.
        await rm(file, {force: true})
        await writeFile(file, content)
        // Set after the write, as a umask or a default ACL of the directory takes bits from a mode given at creation.
        if (path.endsWith(".sh")) await chmod(file, 0o755)
    }

    const paths = [...copied.filter(path => config.console || !path.startsWith(`${HTDOCS}/`)), ...Object.keys(files)]
    if (config.console) paths.push(...await writeConsole(outdir, options))

    return [...new Set(paths)].sort()
}
