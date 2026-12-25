#!/bin/bash
# Starts every SSH session with the environment and the directory of the server, as exec and run have.
# Usage: ssh-session.sh <PID of the server>

# The terminal, the shell and the SSH variables are the session's own.
if [ -r "/proc/$1/environ" ]; then
    while IFS= read -r -d '' pair; do
        case "$pair" in TERM=* | SHELL=* | SSH_*) ;; *) export "$pair" 2> /dev/null ;; esac
    done < "/proc/$1/environ"
fi

if [ -x "/proc/$1/cwd" ]; then
    cd -P "/proc/$1/cwd"
fi

# sshd runs a command this way, and a login shell when there is none.
[ -n "${SSH_ORIGINAL_COMMAND-}" ] && exec "$SHELL" -c "$SSH_ORIGINAL_COMMAND"
exec -l "$SHELL"
