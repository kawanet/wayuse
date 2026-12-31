# Profiles

Use a named profile to switch servers without storing tokens in your project.

```sh
npx wayuse --profile production status      # reads ~/.config/wayuse/production.env
```

```sh
# ~/.config/wayuse/production.env
WAYUSE_URL=https://wayuse.example.org/
WAYUSE_JWT=...
```

## THE FILE

`--profile <name>` reads `~/.config/wayuse/<name>.env` in the same format as `--env-file`.
An absolute `XDG_CONFIG_HOME` replaces `~/.config`.

If you create a profile by hand, keep its token private.

```sh
mkdir -p ~/.config/wayuse
chmod 700 ~/.config/wayuse
chmod 600 ~/.config/wayuse/production.env
```

## THE OPTION

Place `--profile` and `--env-file` before the command.
For each variable, the environment takes precedence over `--env-file`, which takes precedence over profiles.
Within each group, the last file wins. For example, load a signing key and a server URL together.

```sh
npx wayuse --profile sign --profile production jwt sign --sub alice --format url
```

A name takes a `/` for a directory under `wayuse`, and may not start with one.
`--env-file` takes a file anywhere.

## THE DEFAULT

Client commands read `default.env` if it exists and you specify neither `--profile` nor `--env-file`.

```sh
npx wayuse status                           # reads ~/.config/wayuse/default.env
npx wayuse --profile production status      # reads production.env alone
npx wayuse --env-file .env status           # reads .env alone
```

`wayuse build` and `wayuse server` read only the files you specify. The variables are set before the command starts.

## KEYS

| File under `~/.config/wayuse/` | Contents | How to read it |
|---|---|---|
| `sign.env` | Private and public keys | `wayuse --profile sign jwt sign --sub alice` |
| `server.env` | Public key only | `wayuse --profile server server` |
| `default.env` | Token | The client reads it by default. |

Only `default.env` is read automatically. See [Tokens](tokens.md) to create these files.
