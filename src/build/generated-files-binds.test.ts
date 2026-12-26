import assert from "node:assert/strict"
import {describe, it} from "node:test"
import {resolveConfig} from "./config.ts"
import {ConfigError} from "./config/config-check.ts"
import {generatedFilesOf} from "./generated-files.ts"

const TITLE = "build/generated-files-binds.test.ts"

describe(TITLE, () => {
    const config = resolveConfig({}, "wayuse.config.ts")
    const docker = {
        ports: ["127.0.0.1:9580:9580"],
        volumes: ["./packages/server:/opt/server:ro", "/srv/data:/data"],
        mounts: ["source=./packages/wayuse,target=/opt/wayuse,type=bind,readonly", "type=bind,src=../shared,dst=/shared"],
    }

    it("lists the binds in compose.yml after the home, as the paths from the directory of compose.yml", () => {
        const compose = generatedFilesOf(config, {docker, projectDir: "../.."})["compose.yml"]!
        assert.match(compose, /^ {4}volumes:\n {6}- "home_wayuse:\/home\/wayuse"\n {6}- "\.\.\/\.\.\/packages\/server:\/opt\/server:ro"\n {6}- "\/srv\/data:\/data"\n/m)
        assert.match(compose, /^ {6}- type: bind\n {8}source: "\.\.\/\.\.\/packages\/wayuse"\n {8}target: "\/opt\/wayuse"\n {8}read_only: true\n {8}bind:\n {10}create_host_path: false\n/m)
        assert.match(compose, /^ {6}- type: bind\n {8}source: "\.\.\/\.\.\/\.\.\/shared"\n {8}target: "\/shared"\n {8}bind:\n {10}create_host_path: false\n$/m)
    })

    it("binds the directory of the configuration at docker.workspaceFolder, ahead of docker.mounts", () => {
        const docker = {ports: [], workspaceFolder: "/workspaces/myproject", mounts: ["type=bind,source=/srv/more,target=/more"]}
        const compose = generatedFilesOf(config, {docker, projectDir: "../.."})["compose.yml"]!
        assert.match(compose, /^ {6}- type: bind\n {8}source: "\.\.\/\.\.\/"\n {8}target: "\/workspaces\/myproject"\n {8}bind:\n {10}create_host_path: false\n {6}- type: bind\n {8}source: "\/srv\/more"\n/m)
        const run = generatedFilesOf(config, {runner: "sh", docker, projectDir: "../.."})["docker-run.sh"]!
        assert.match(run, /^PROJECT_DIR=\$\(cd "\$\(dirname "\$0"\)\/\.\.\/\.\." && pwd\)$/m)
        assert.match(run, /^ {4}--mount "type=bind,source=\$PROJECT_DIR,target=\/workspaces\/myproject" \\\n {4}--mount "type=bind,source=\/srv\/more,target=\/more" \\$/m)
    })

    it("keeps ./ in compose.yml where it is in the directory of the configuration", () => {
        const compose = generatedFilesOf(config, {docker})["compose.yml"]!
        assert.match(compose, /^ {6}- "\.\/packages\/server:\/opt\/server:ro"$/m)
        assert.match(compose, /^ {8}source: "\.\/packages\/wayuse"$/m)
    })

    it("writes no line of binds in compose.yml unless docker.volumes or docker.mounts is given", () => {
        const compose = generatedFilesOf(config)["compose.yml"]!
        assert.match(compose, /^ {4}volumes:\n {6}- "home_wayuse:\/home\/wayuse"\n$/m)
        assert.doesNotMatch(compose, /type: bind/)
    })

    it("gives docker run the binds after the home, as the paths from the directory of the configuration", () => {
        const run = generatedFilesOf(config, {runner: "sh", docker, projectDir: "../.."})["docker-run.sh"]!
        assert.match(run, /^PROJECT_DIR=\$\(cd "\$\(dirname "\$0"\)\/\.\.\/\.\." && pwd\)$/m)
        assert.match(run, /^ {4}-v wayuse_home_wayuse:\/home\/wayuse \\\n {4}-v "\$PROJECT_DIR\/packages\/server:\/opt\/server:ro" \\\n {4}-v "\/srv\/data:\/data" \\\n/m)
        assert.match(run, /^ {4}--mount "source=\$PROJECT_DIR\/packages\/wayuse,target=\/opt\/wayuse,type=bind,readonly" \\\n {4}--mount "type=bind,src=\$PROJECT_DIR\/\.\.\/shared,dst=\/shared" \\\n {4}"\$@" \\$/m)
    })

    it("escapes in docker-run.sh what the shell would read in the binds, and leaves PROJECT_DIR to expand", () => {
        const odd = {ports: [], volumes: ["./da`ta:/da\\ta"], mounts: ["type=bind,source=./da`ta,target=/da\\ta"]}
        const run = generatedFilesOf(config, {runner: "sh", docker: odd})["docker-run.sh"]!
        assert.match(run, /^ {4}-v "\$PROJECT_DIR\/da\\`ta:\/da\\\\ta" \\$/m)
        assert.match(run, /^ {4}--mount "type=bind,source=\$PROJECT_DIR\/da\\`ta,target=\/da\\\\ta" \\$/m)
    })

    it("writes in compose.yml the same binds as the YAML text, with a backslash as a pair", () => {
        const odd = {ports: [], volumes: ["./da`ta:/da\\ta"], mounts: ["type=bind,source=./da`ta,target=/da\\ta"]}
        const compose = generatedFilesOf(config, {docker: odd})["compose.yml"]!
        assert.match(compose, /^ {6}- "\.\/da`ta:\/da\\\\ta"$/m)
        assert.match(compose, /^ {8}source: "\.\/da`ta"$/m)
        assert.match(compose, /^ {8}target: "\/da\\\\ta"$/m)
    })

    it("takes the directory of docker-run.sh for the directory of the configuration where they are the same", () => {
        const run = generatedFilesOf(config, {runner: "sh", docker})["docker-run.sh"]!
        assert.match(run, /^PROJECT_DIR=\$\(cd "\$\(dirname "\$0"\)" && pwd\)$/m)
    })

    it("refuses a path from ./ or ../ where the path to the directory of the configuration has a character that the files could not say", () => {
        const projectDir = "../configs$dev"
        for (const runner of ["compose", "sh"] as const) {
            assert.throws(() => generatedFilesOf(config, {runner, docker, projectDir}), ConfigError, runner)
        }
        const absolute = {ports: [], volumes: ["/srv/data:/data"], mounts: ["type=bind,source=/srv/more,target=/more"]}
        assert.doesNotThrow(() => generatedFilesOf(config, {runner: "compose", docker: absolute, projectDir}))
        assert.doesNotThrow(() => generatedFilesOf(config, {runner: "sh", docker: absolute, projectDir}))
        assert.doesNotThrow(() => generatedFilesOf(config, {runner: "compose", projectDir}))
        assert.doesNotThrow(() => generatedFilesOf(config, {runner: "sh", projectDir}))
    })

    it("sets no PROJECT_DIR in docker-run.sh unless a path starts with ./ or ../", () => {
        assert.doesNotMatch(generatedFilesOf(config, {runner: "sh"})["docker-run.sh"]!, /PROJECT_DIR/)
        const absolute = {ports: [], volumes: ["/srv/data:/data"], mounts: ["type=bind,source=/srv/more,target=/more"]}
        const run = generatedFilesOf(config, {runner: "sh", docker: absolute})["docker-run.sh"]!
        assert.doesNotMatch(run, /PROJECT_DIR/)
        assert.match(run, /^ {4}-v "\/srv\/data:\/data" \\$/m)
        assert.match(run, /^ {4}--mount "type=bind,source=\/srv\/more,target=\/more" \\$/m)
    })
})
