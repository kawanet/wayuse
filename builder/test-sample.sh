#!/bin/bash
# From a checkout with Docker, Compose, curl, jq and port 9580 free:
# npm install
# ./builder/test-sample.sh quickstart
set -euo pipefail

cd "$(dirname "$0")/.."
# The samples pass this on. The test builds with the sample's own screens.
unset WAYUSE_SCREEN_OUTPUTS
sample=${1:?Give the name of a directory in packages/build/samples}
[[ $sample =~ ^[a-z0-9-]+$ && -f packages/build/samples/$sample/wayuse.config.mjs ]] || {
    echo "Unknown or unbuilt sample: $sample" >&2
    exit 1
}

make -C builder/pack pack

# A key pair of this run alone: the container takes the public half, and the checks send a token.
keys=$(node_modules/.bin/wayuse jwt keygen)
WAYUSE_JWT_PUBLIC_KEY=$(sed -n 's/^WAYUSE_JWT_PUBLIC_KEY=//p' <<<"$keys")
export WAYUSE_JWT_PUBLIC_KEY
token=$(WAYUSE_JWT_PRIVATE_KEY=$(sed -n 's/^WAYUSE_JWT_PRIVATE_KEY=//p' <<<"$keys") node_modules/.bin/wayuse jwt sign --sub test-sample)

mkdir -p tmp
work=$(mktemp -d "$PWD/tmp/smoke-XXXXXXXX")
cd "$work"
project=${PWD##*/}
user=$(node --input-type=module -e "import sample from '@wayuse/build/samples/$sample/wayuse.config.mjs'; console.log(sample.user?.name ?? 'wayuse')")
label="wayuse.sample=$project"
container=
compose=(docker compose -p "${project,,}" -f docker/wayuse/compose.yml)

cleanup() {
    result=$?
    set +e
    if [[ -f .devcontainer/devcontainer.json ]]; then
        container=$(docker ps -aq --filter "label=$label")
    fi
    if [[ -n $container ]]; then
        if ((result)); then docker logs --tail 100 "$container" >&2; fi
        if [[ ! -f docker/wayuse/compose.yml ]]; then docker rm -f "$container" >/dev/null; fi
    fi
    if [[ -f docker/wayuse/compose.yml ]]; then
        "${compose[@]}" down -v --rmi local
    elif [[ -f docker/wayuse/docker-run.sh ]]; then
        docker volume rm "${project,,}_home_$user"
        docker image rm "${project,,}-wayuse"
    elif [[ -f .devcontainer/devcontainer.json ]]; then
        docker volume rm "${project,,}_home_$user"
        docker image ls --format '{{.Repository}}:{{.Tag}}' "vsc-${project,,}-*" | xargs -r docker image rm
    fi
    cd ../..
    rm -rf "$work"
}
trap cleanup EXIT

echo "export {default} from '@wayuse/build/samples/$sample/wayuse.config.mjs'" >wayuse.config.mjs
../../node_modules/.bin/wayuse-build

# Install the checkout's packages even when their minor version is not on npm yet.
dir=docker/wayuse
if [[ -f .devcontainer/devcontainer.json ]]; then dir=.devcontainer; fi
cp ../../builder/pack/{server,wayuse}.tgz "$dir/"
manifest="$dir/rootfs/opt/wayuse/package.json"
jq '.dependencies["@wayuse/server"] = "file:./server.tgz" |
    .dependencies.wayuse = "file:./wayuse.tgz"' "$manifest" >package.tmp
mv package.tmp "$manifest"
sed 's|^COPY rootfs/opt/wayuse/package.json /opt/wayuse/$|COPY rootfs/opt/wayuse/package.json server.tgz wayuse.tgz /opt/wayuse/|' \
    "$dir/Dockerfile" >Dockerfile.tmp
mv Dockerfile.tmp "$dir/Dockerfile"

if [[ -f .devcontainer/devcontainer.json ]]; then
    npx --yes @devcontainers/cli@0.93.0 up --workspace-folder "$PWD" \
        --mount-workspace-git-root false --id-label "$label" >up.json
    container=$(jq -er .containerId up.json)
elif [[ -f docker/wayuse/docker-run.sh ]]; then
    unset WAYUSE_IMAGE
    docker/wayuse/docker-build.sh
    container=$(docker/wayuse/docker-run.sh -d)
else
    if [[ -f ../../packages/build/samples/$sample/docker-compose.yml ]]; then
        cp "../../packages/build/samples/$sample/docker-compose.yml" .
        compose=(docker compose -p "${project,,}" -f docker-compose.yml)
    fi
    "${compose[@]}" up -d --build
    container=$("${compose[@]}" ps -q wayuse)
fi

# The server can answer before sway has a screen.
check_api() {
    echo "GET /$1"
    curl -fsS --max-time 3 -H "Authorization: Bearer $token" "http://127.0.0.1:9580/$1" | jq -e "$2"
}

for attempt in {1..30}; do
    if [[ $(docker inspect -f '{{.State.Running}}' "$container") != true ]]; then break; fi
    if check_api wayuse/status '.os.hostname | strings | length > 0' &&
       check_api slot/ '.data | arrays | length > 0'; then
        exit 0
    fi
    sleep 1
done
echo "$sample did not start" >&2
exit 1
