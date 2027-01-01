# Tokens

[@wayuse/server](../packages/server/README.md) takes a JWT signed with Ed25519, and holds the public key alone.
The private key stays with whoever issues the tokens, outside the container.
[wayuse](../packages/wayuse/README.md) makes the key pair and signs the tokens with it.

## THE KEY PAIR

```sh
mkdir -p -m 700 ~/.config/wayuse
npx wayuse jwt keygen -o ~/.config/wayuse/sign.env
npx wayuse --profile sign jwt public-key -o ~/.config/wayuse/server.env
```

Keep the pair in `sign.env` and give the server only `server.env`. See [Profiles](profiles.md#keys).
JWT commands refuse to overwrite files. Omit `-o` or use `-o -` for standard output.

| Environment variable | Read by | Meaning |
|---|---|---|
| `WAYUSE_JWT_PRIVATE_KEY` | `wayuse jwt sign`, `wayuse jwt public-key` | The key tokens are signed with. |
| `WAYUSE_JWT_PUBLIC_KEY` | @wayuse/server | The key tokens are verified with. |

## A TOKEN

```sh
npx wayuse --profile sign jwt sign --sub alice               # a JWT for "alice"
npx wayuse --profile sign jwt sign --sub alice --format env  # the same as a line for an .env file: WAYUSE_JWT=
npx wayuse --profile sign jwt sign --sub alice --format url  # the same in a link that signs in to the console
```

Save the token in the [default client profile](profiles.md#the-default), separate from the keys.

```sh
npx wayuse --profile sign jwt sign --sub alice --format env -o ~/.config/wayuse/default.env
npx wayuse auth me  # the claims, as the server reads them
```

A token carries `aud`, `sub` and `iat`. It never expires unless it carries `exp`.
`aud` is `wayuse` unless `--aud` names another. It must be `auth.audience` of the image's [configuration](configuration.md#the-items).
`--claim <name>` adds a claim set to true, and `--claim <name>=<value>` one set to a string.

`--format url` prints `<WAYUSE_URL>console/#!?jwt=<JWT>`, a link that signs in to the [console](console.md).
The server is not asked for it. Set `WAYUSE_URL` to where the browser reaches the server.

## THE SERVER

Send `Authorization: Bearer <JWT>` with HTTP requests. A missing or invalid token returns 401.
`/ok` and static files are public.

For VNC, `exec`, `run` and Chrome DevTools WebSockets, send the Bearer token or request a one-time ticket with `POST /auth/ticket`.
Browsers pass the returned `protocols` to the WebSocket constructor. The ticket expires after 30 seconds or one use.

Pass the public key to the container at startup.

```sh
docker run --env-file ~/.config/wayuse/server.env ... my-wayuse
```

With Docker Compose, use the same file.

```sh
docker compose --env-file ~/.config/wayuse/server.env up -d
```

The generated files forward `WAYUSE_JWT_PUBLIC_KEY` by default. A [`docker.env`](container.md#environment-variables) of your own has to name it with `true`. Keep the private key on the signing host.

## WITHOUT TOKENS

With `auth: false`, anyone can use the HTTP APIs. `GET /auth/me` returns `{"me": {}}`.
JWT-protected WebSockets, `POST /auth/ticket` and `POST /ssh/authorized_keys` return 404. [SSH](terminal.md#ssh) still checks public keys.

## OUT OF SERVICE

The server returns `503` even for `/ok` and the console if authentication is enabled without a public key, or if `auth: false` is combined with a JWT public key or a feature that lets a token holder run commands.
