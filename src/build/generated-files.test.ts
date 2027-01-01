import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {describe, it} from "node:test"
import {DEFAULT_URL} from "../client/cli-api.ts"
import {DEFAULT_PORT} from "../server/defaults.ts"
import {config} from "../test-utils/build-config.ts"
import {projectOf} from "./compose.ts"
import {resolveConfig} from "./config.ts"
import {generatedFilesOf} from "./generated-files.ts"

const TITLE = "build/generated-files.test.ts"

describe(TITLE, () => {
    // The three packages do not depend on one another, so nothing but this test holds their port together.
    it("listens in the image on the port the server and the client take by default", () => {
        const port = String(DEFAULT_PORT)
        assert.equal(new URL(DEFAULT_URL).port, port)
        assert.equal(generatedFilesOf(config)["Dockerfile"]!.match(/^EXPOSE (\d+)$/m)?.[1], port)

        const start = readFileSync(new URL("../../packages/build/rootfs/opt/wayuse/service.d/server-start.sh", import.meta.url), "utf8")
        assert.equal(start.match(/ --port=(\d+)$/m)?.[1], port)

        // The compose file publishes the port under its own number, which is where the client's default looks.
        const compose = generatedFilesOf(config)["compose.yml"]!
        assert.equal(compose.match(/^ +- "127\.0\.0\.1:(\d+):(\d+)"$/m)?.slice(1).join(), `${port},${port}`)
        assert.equal(compose.match(/^ +# From this host alone, the console is (\S+)$/m)?.[1], `${DEFAULT_URL}console/`)
    })

    it("publishes the ports that docker.ports names, without Docker Compose too", () => {
        const docker = {ports: ["0.0.0.0:19580:9580", "127.0.0.1:9222:9223"]}
        const compose = generatedFilesOf(config, {docker})["compose.yml"]!
        assert.match(compose, /^ {6}- "0\.0\.0\.0:19580:9580"\n {6}- "127\.0\.0\.1:9222:9223"$/m)
        assert.doesNotMatch(compose, /From this host alone/)
        const run = generatedFilesOf(config, {runner: "sh", docker})["docker-run.sh"]!
        assert.match(run, /^ {4}-p "0\.0\.0\.0:19580:9580" \\\n {4}-p "127\.0\.0\.1:9222:9223" \\$/m)

        assert.doesNotMatch(generatedFilesOf(config, {docker: {ports: []}})["compose.yml"]!, /^ {4}ports:/m)
        assert.doesNotMatch(generatedFilesOf(config, {runner: "sh", docker: {ports: []}})["docker-run.sh"]!, /^ {4}-p /m)
    })

    it("names the host as docker.hostname or docker.uts says, without Docker Compose too", () => {
        const named = {ports: ["127.0.0.1:9580:9580"], hostname: "myhost-wayuse"}
        assert.match(generatedFilesOf(config, {docker: named})["compose.yml"]!, /^ {4}hostname: "myhost-wayuse"$/m)
        assert.match(generatedFilesOf(config, {runner: "sh", docker: named})["docker-run.sh"]!, /^ {4}--hostname "myhost-wayuse" \\$/m)
        const shared = {ports: ["127.0.0.1:9580:9580"], uts: "host" as const}
        assert.match(generatedFilesOf(config, {docker: shared})["compose.yml"]!, /^ {4}uts: "host"$/m)
        assert.match(generatedFilesOf(config, {runner: "sh", docker: shared})["docker-run.sh"]!, /^ {4}--uts host \\$/m)
    })

    it("sizes /dev/shm for the most screens at their largest, unless docker.shmSize says otherwise", () => {
        const sizeOf = (input: Parameters<typeof resolveConfig>[0], docker?: {shmSize: string}) => {
            const resolved = resolveConfig(input, "wayuse.config.ts")
            const options = {docker: {ports: ["127.0.0.1:9580:9580"], ...docker}}
            const compose = generatedFilesOf(resolved, options)["compose.yml"]!.match(/^ {4}shm_size: "(\w+)"$/m)?.[1]
            const run = generatedFilesOf(resolved, {runner: "sh", ...options})["docker-run.sh"]!.match(/^ {4}--shm-size (\w+) \\$/m)?.[1]
            assert.equal(run, compose)
            return compose
        }
        assert.equal(sizeOf({}), "400m")
        assert.equal(sizeOf({screen: {maxWidth: 1280, maxHeight: 960}}), "200m")
        assert.equal(sizeOf({screen: {maxWidth: 2560, maxHeight: 1920}}), "500m")
        assert.equal(sizeOf({screen: {maxWidth: 4096, maxHeight: 4096}}), "1600m")
        assert.equal(sizeOf({}, {shmSize: "1g"}), "1g")
    })

    it("passes on the names of docker.env with true alone, as each runner takes them", () => {
        const docker = {ports: [], env: {EDITOR: "vim", WAYUSE_JWT_PUBLIC_KEY: true, NULL: true} as const}
        const compose = generatedFilesOf(config, {docker})["compose.yml"]!
        assert.match(compose, /^ {4}environment:\n {6}#.*\n {6}- "WAYUSE_JWT_PUBLIC_KEY"\n {6}- "NULL"$/m)
        const run = generatedFilesOf(config, {runner: "sh", docker})["docker-run.sh"]!
        assert.match(run, /^ {4}-e WAYUSE_JWT_PUBLIC_KEY \\\n {4}-e NULL \\$/m)
        assert.doesNotMatch(run, /export (WAYUSE_JWT_PUBLIC_KEY|NULL)=/)
        const json = JSON.parse(generatedFilesOf(config, {runner: "devcontainer", docker})["devcontainer.json"]!.replace(/^\/\/.*\n/, ""))
        assert.deepEqual(json.runArgs.slice(-4), ["-e", "WAYUSE_JWT_PUBLIC_KEY", "-e", "NULL"])
        assert.equal(json.containerEnv, undefined)

        // The image has the strings, and none of the others.
        const dockerfile = generatedFilesOf(config, {docker})["Dockerfile"]!
        assert.match(dockerfile, /^ENV EDITOR="vim"$/m)
        assert.doesNotMatch(dockerfile, /^ENV (WAYUSE_JWT_PUBLIC_KEY|NULL)=/m)
    })

    it("passes nothing on without a name with true", () => {
        for (const env of [{}, {EDITOR: "vim"}] as Record<string, string>[]) {
            const docker = {ports: [], env}
            assert.doesNotMatch(generatedFilesOf(config, {docker})["compose.yml"]!, /environment:/)
            assert.doesNotMatch(generatedFilesOf(config, {runner: "sh", docker})["docker-run.sh"]!, /^ {4}-e /m)
        }
    })

    it("passes on what the server of the image takes, without docker.env", () => {
        const namesOf = (input: Parameters<typeof resolveConfig>[0]): (string | undefined)[] => {
            const run = generatedFilesOf(resolveConfig(input, "wayuse.config.ts"), {runner: "sh"})["docker-run.sh"]!
            return [...run.matchAll(/^ {4}-e (\w+) \\$/gm)].map(match => match[1])
        }
        assert.deepEqual(namesOf({}), ["WAYUSE_JWT_PUBLIC_KEY", "WAYUSE_SCREEN_OUTPUTS"])
        assert.deepEqual(namesOf({auth: false}), ["WAYUSE_SCREEN_OUTPUTS"])
        assert.deepEqual(namesOf({screen: {outputs: 0}}), ["WAYUSE_JWT_PUBLIC_KEY"])
        assert.deepEqual(namesOf({auth: false, screen: {outputs: 0}}), [])
        assert.match(generatedFilesOf(config)["compose.yml"]!, /^ {4}environment:\n {6}#.*\n {6}- "WAYUSE_JWT_PUBLIC_KEY"\n {6}- "WAYUSE_SCREEN_OUTPUTS"$/m)
    })

    it("gives an image without a screen neither a number of screens nor a size of /dev/shm", () => {
        const resolved = resolveConfig({screen: {outputs: 0}, auth: false}, "wayuse.config.ts")
        const docker = {ports: []}
        const compose = generatedFilesOf(resolved, {docker})["compose.yml"]!
        assert.doesNotMatch(compose, /shm|environment|SCREEN/)
        const run = generatedFilesOf(resolved, {runner: "sh", docker})["docker-run.sh"]!
        assert.doesNotMatch(run, /shm|SCREEN/)
        // A blank line would end the command.
        assert.match(run, /^exec docker run (.* \\\n)+ {4}"\$WAYUSE_IMAGE"\n$/m)
        assert.doesNotMatch(generatedFilesOf(resolved, {runner: "devcontainer", docker})["devcontainer.json"]!, /shm/)
    })

    it("sizes /dev/shm of an image without a screen as docker.shmSize says", () => {
        const resolved = resolveConfig({screen: {outputs: 0}}, "wayuse.config.ts")
        const docker = {ports: [], shmSize: "1g"}
        const compose = generatedFilesOf(resolved, {docker})["compose.yml"]!
        assert.match(compose, /^ {4}shm_size: "1g"$/m)
        assert.doesNotMatch(compose, /sway/)
        assert.match(generatedFilesOf(resolved, {runner: "sh", docker})["docker-run.sh"]!, /^ {4}--shm-size 1g \\$/m)
        assert.match(generatedFilesOf(resolved, {runner: "devcontainer", docker})["devcontainer.json"]!, /"--shm-size=1g"/)
    })

    it("writes the files of one runner alone, which is Docker Compose unless output.runner says otherwise", () => {
        const names = (files: Record<string, string>) => Object.keys(files).filter(name => !name.startsWith("rootfs/")).sort()
        assert.deepEqual(names(generatedFilesOf(config)), ["Dockerfile", "compose.yml"])
        assert.deepEqual(names(generatedFilesOf(config, {runner: "compose"})), ["Dockerfile", "compose.yml"])
        assert.deepEqual(names(generatedFilesOf(config, {runner: "sh"})), ["Dockerfile", "docker-build.sh", "docker-run.sh"])
        assert.deepEqual(names(generatedFilesOf(config, {runner: "devcontainer"})), ["Dockerfile", "devcontainer.json"])
    })

    it("names the project as Docker Compose does", () => {
        assert.equal(projectOf("my-wayuse"), "my-wayuse")
        assert.equal(projectOf("My.Project_2"), "myproject_2")
        assert.equal(projectOf("-_x"), "x")
        assert.equal(projectOf("+.+"), "wayuse")
    })

    it("uses docker.homeVolume verbatim across runners and worktrees", () => {
        const docker = {ports: [], homeVolume: "Shared.Home-1"}
        const compose = generatedFilesOf(config, {docker, project: "app"})["compose.yml"]!
        assert.match(compose, /^  home_wayuse:\n    name: "Shared\.Home-1"$/m)
        const run = generatedFilesOf(config, {docker, project: ".app.one", runner: "sh"})["docker-run.sh"]!
        assert.ok(run.includes("-v Shared.Home-1:/home/wayuse "))
        const dev = generatedFilesOf(config, {docker, project: ".app.two", runner: "devcontainer"})["devcontainer.json"]!
        assert.ok(dev.includes("source=Shared.Home-1,target=/home/wayuse,type=volume"))
    })

    it("shares a normalized home volume across runners in a dot-prefixed worktree", () => {
        const alice = resolveConfig({user: {name: "alice"}}, "wayuse.config.ts")
        const project = ".Wayuse.xxxx"
        const compose = generatedFilesOf(alice, {project})["compose.yml"]!
        assert.match(compose, /^  home_alice:\n    name: "wayusexxxx_home_alice"$/m)
        const run = generatedFilesOf(alice, {project, runner: "sh"})["docker-run.sh"]!
        assert.ok(run.includes("-v wayusexxxx_home_alice:/home/alice "))
        const dev = generatedFilesOf(alice, {project, runner: "devcontainer"})["devcontainer.json"]!
        assert.ok(dev.includes("source=wayusexxxx_home_alice,target=/home/alice,type=volume"))
    })

    it("names in the scripts the image, the container and the volume Docker Compose would", () => {
        const files = generatedFilesOf(config, {runner: "sh", project: "My.Project"})
        // A tag or a registry in WAYUSE_IMAGE would make no name of a container.
        assert.match(files["docker-run.sh"]!, /^exec docker run --rm --name myproject-wayuse-1 \\$/m)
        assert.match(files["docker-build.sh"]!, /^export WAYUSE_IMAGE=\$\{WAYUSE_IMAGE:-"myproject-wayuse"\}$/m)
        assert.match(files["docker-run.sh"]!, /^export WAYUSE_IMAGE=\$\{WAYUSE_IMAGE:-"myproject-wayuse"\}$/m)
        assert.match(files["docker-run.sh"]!, /^ {4}-v myproject_home_wayuse:\/home\/wayuse \\$/m)
    })

    it("gives docker run the variables compose.yml gives, and the arguments ahead of the image", () => {
        for (const input of [{apps: {chrome: {}}}, {auth: false}] as const) {
            const resolved = resolveConfig(input, "wayuse.config.ts")
            const composed = [...generatedFilesOf(resolved)["compose.yml"]!.matchAll(/^ {6}- "(WAYUSE_\w+)"$/gm)].map(match => match[1])
            const run = generatedFilesOf(resolved, {runner: "sh"})["docker-run.sh"]!
            assert.deepEqual([...run.matchAll(/^ {4}-e (\w+) \\$/gm)].map(match => match[1]), composed)
            assert.notEqual(composed.length, 0)
            assert.match(run, /\n {4}"\$@" \\\n {4}"\$WAYUSE_IMAGE"\n$/)
        }
        assert.match(generatedFilesOf(config, {runner: "sh"})["docker-build.sh"]!, /^exec docker build -t "\$WAYUSE_IMAGE" "\$@" "\$\(dirname "\$0"\)"$/m)
    })
})
