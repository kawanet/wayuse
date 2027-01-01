import type * as declared from "@wayuse/build"
import {basename, dirname, join, resolve} from "node:path"
import {pathToFileURL} from "node:url"
import {parseArgs} from "node:util"
import {soleOptionOf} from "../utils/sole-option.ts"
import {resolveConfig} from "./config.ts"
import {ConfigError} from "./config/config-check.ts"
import {consoleTerserOf, consoleVarsOf} from "./config/config-console.ts"
import {devcontainerOptionsOf} from "./config/config-devcontainer.ts"
import {dockerOf} from "./config/config-docker.ts"
import {findConfigFile, isFile} from "./config/config-file.ts"
import {outputDirOf, runnerOf} from "./config/config-output.ts"
import {projectPathOf, workspacePathOf} from "./docker-binds.ts"
import {BUILD_USAGE} from "./usage.ts"
import {VERSION} from "./version.ts"
import {writeBuildDir} from "./write-build-dir.ts"

const EXIT_USAGE = 2
const EXIT_FAILURE = 1

const readArgs = (args: string[]) => parseArgs({
    args,
    options: {
        config: {type: "string", short: "c"},
        dir: {type: "string", short: "d"},
        runner: {type: "string"},
    },
}).values

// The reason, and where the help is. The usage itself would push the reason up the screen.
const usageError = (message: string): number => {
    process.stderr.write(`${message}\n@wayuse/build ${VERSION}. Run "wayuse-build --help" for the options.\n`)
    return EXIT_USAGE
}

// Node strips the types of a .ts file outside node_modules, so the file is imported as it is.
const loadConfig = async (file: string): Promise<unknown> => {
    // Checked ahead, so a module the configuration itself imports is not taken for the configuration.
    if (!await isFile(file)) throw new ConfigError("not found")
    const module = await import(pathToFileURL(resolve(file)).href) as {default?: unknown}
    if (module.default == null) throw new ConfigError(`${file} has no default export`)
    return module.default
}

export const CLI: typeof declared.CLI = async ({args}) => {
    const sole = soleOptionOf(args)
    if (sole === "help") {
        process.stdout.write(BUILD_USAGE)
        return 0
    }

    if (sole === "version") {
        process.stdout.write(`@wayuse/build ${VERSION}\n`)
        return 0
    }

    let options: ReturnType<typeof readArgs>

    try {
        options = readArgs(args)
    } catch (error) {
        return usageError((error as Error).message)
    }

    // Said in words: an error of import would not tell that there is no configuration here.
    const configFile = options.config ?? await findConfigFile(process.cwd())
    if (configFile == null) return usageError("no wayuse.config.ts, .mjs or .js in this directory, and no -c")

    try {
        const input = await loadConfig(configFile) as declared.WayuseBuild.Config
        // The directory is left out, so the image tells nothing of where it was built.
        const config = resolveConfig(input, basename(configFile))
        const dir = outputDirOf(input, options.dir)
        // Outside rootfs/, the scripts name the image after the directory, as Docker Compose names its project.
        const root = dirname(resolve(configFile))
        const project = basename(root)
        const projectDir = projectPathOf(resolve(dir), root)
        const workspaceDir = workspacePathOf(resolve(dir), root)
        const files = await writeBuildDir(config, dir, {vars: consoleVarsOf(input), terser: consoleTerserOf(input), project, projectDir, workspaceDir, runner: runnerOf(input, options.runner), docker: dockerOf(input), devcontainer: devcontainerOptionsOf(input)})
        for (const file of files) process.stdout.write(`${join(dir, file)}\n`)
        return 0
    } catch (error) {
        if (!(error instanceof ConfigError)) throw error
        process.stderr.write(`${configFile}: ${error.message}\n`)
        return EXIT_FAILURE
    }
}
