#!/bin/bash
# Clears what a run before left in the container, then runs the scripts of each directory it has for them.
set -eu

# No match for a directory with nothing in it.
shopt -s nullglob

# The image leaves it to the user of this run, whose uid may not be that of the build.
mkdir -p -m 700 "${XDG_RUNTIME_DIR:?}"

# A socket left from before `docker restart` would pass for a running sway.
rm -rf "${XDG_RUNTIME_DIR:?}"/*

# Read into this shell ahead of everything else, so every script and service has what they set.
for file in /opt/wayuse/environment.d/*.sh /etc/xdg/wayuse/environment.d/*.sh; do
    echo "environment: $file" >&2
    set -a
    . "$file"
    set +a
done

# The services wait for these, so each one runs to its end in turn.
for file in /opt/wayuse/prestart.d/*.sh /etc/xdg/wayuse/prestart.d/*.sh; do
    echo "prestart: $file" >&2
    bash "$file"
done

# These run beside the services, each left to end on its own.
for file in /opt/wayuse/poststart.d/*.sh /etc/xdg/wayuse/poststart.d/*.sh; do
    # set +e, so that one which fails is named with its status all the same.
    ( set +e; bash "$file"; echo "poststart: $file exited with $?" >&2 ) &
done

# Each service is a script of its own, so the set of them is what the directories hold.
services=()
for file in /opt/wayuse/service.d/*.sh /etc/xdg/wayuse/service.d/*.sh; do
    # supervise.sh takes each command as one string and splits it into words, which a name with a space would not survive.
    case $file in *[[:space:]]*) echo "service: $file is left out, as its name has a space in it" >&2; continue ;; esac
    services+=("bash $file")
done

exec /opt/wayuse/bin/supervise.sh "${services[@]}"
