import assert from "node:assert/strict"
import {mkdir, mkdtemp, rm, symlink, writeFile} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {after, before, describe, it} from "node:test"
import {EnvFileError, type MutableEnv, loadEnvFiles} from "./env-file.ts"

const TITLE = "utils/env-file.test.ts"

describe(TITLE, () => {
    let dir: string
    let first: string
    let second: string

    before(async () => {
        dir = await mkdtemp(join(tmpdir(), "wayuse-env-"))
        first = join(dir, "first.env")
        second = join(dir, "second.env")
        await writeFile(first, "A=first\nONLY_FIRST=1\n# a comment\n")
        await writeFile(second, "A=second\nONLY_SECOND=two words\n")
    })

    after(async () => {
        await rm(dir, {recursive: true, force: true})
    })

    it("reads a relative file from the cwd given, and names it as it was given", () => {
        const env: MutableEnv = {}
        loadEnvFiles(["first.env"], env, dir)
        assert.deepEqual(env, {A: "first", ONLY_FIRST: "1"})
        assert.throws(() => loadEnvFiles(["none.env"], {}, dir), (error: Error) => error instanceof EnvFileError && error.message === "none.env: not found")
    })

    it("reads a path as the system does, with a link before ..", async () => {
        await mkdir(join(dir, "real/sub"), {recursive: true})
        await symlink(join(dir, "real/sub"), join(dir, "link"))
        await writeFile(join(dir, "top.env"), "A=top\n")
        await writeFile(join(dir, "real/top.env"), "A=real\n")

        const absolute: MutableEnv = {}
        loadEnvFiles([`${dir}/link/../top.env`], absolute)
        assert.deepEqual(absolute, {A: "real"})

        const relative: MutableEnv = {}
        loadEnvFiles(["link/../top.env"], relative, dir)
        assert.deepEqual(relative, {A: "real"})
    })

    it("fills in what the environment does not carry", () => {
        const env: MutableEnv = {}
        loadEnvFiles([first], env)
        assert.deepEqual(env, {A: "first", ONLY_FIRST: "1"})
    })

    // What a shell exported is meant: `node --env-file` leaves it alone, and so does this.
    it("leaves what the environment carries, an empty value among it", () => {
        const env: MutableEnv = {A: "exported", ONLY_FIRST: ""}
        loadEnvFiles([first], env)
        assert.deepEqual(env, {A: "exported", ONLY_FIRST: ""})
    })

    // As the two of `node --env-file=.env --env-file=.env.local` do.
    it("takes the last of two files that name the same variable", () => {
        const env: MutableEnv = {}
        loadEnvFiles([first, second], env)
        assert.deepEqual(env, {A: "second", ONLY_FIRST: "1", ONLY_SECOND: "two words"})
    })

    it("does nothing without a file", () => {
        const env: MutableEnv = {A: "exported"}
        loadEnvFiles(undefined, env)
        loadEnvFiles([], env)
        assert.deepEqual(env, {A: "exported"})
    })

    it("names the file it could not read, and leaves the environment as it was", () => {
        const env: MutableEnv = {}
        const missing = join(dir, "missing.env")
        assert.throws(() => loadEnvFiles([first, missing], env), (error: Error) => error instanceof EnvFileError && error.message === `${missing}: not found`)
        assert.deepEqual(env, {})
    })

    it("names the directory given in place of a file", () => {
        assert.throws(() => loadEnvFiles([dir], {}), (error: Error) => error instanceof EnvFileError && error.message === `${dir}: EISDIR`)
    })
})
