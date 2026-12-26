# @wayuse/server

[![npm version](https://img.shields.io/npm/v/@wayuse/server)](https://www.npmjs.com/package/@wayuse/server)

Control a Wayland desktop over HTTP and WebSockets. The server runs inside a wayuse container.

- Serves the [console](https://github.com/kawanet/wayuse/blob/main/docs/console.md), where a browser watches the screens and takes one over through VNC.
- Answers the [HTTP API](https://github.com/kawanet/wayuse/blob/main/docs/api.md) for screens, the clipboard and Chrome tabs.
- Runs [terminal](https://github.com/kawanet/wayuse/blob/main/docs/terminal.md) commands over WebSockets, and lets OpenSSH in.
- Connects Puppeteer and Playwright to [Chrome](https://github.com/kawanet/wayuse/blob/main/docs/chrome.md#devtools) through the same port.
- Signs a browser in to [opencode](https://github.com/kawanet/wayuse/blob/main/docs/opencode.md) and [VS Code](https://github.com/kawanet/wayuse/blob/main/docs/vscode.md).

The [Quickstart](https://github.com/kawanet/wayuse/blob/main/docs/quickstart.md) starts the server inside a container on port 9580.

## COMMAND

An image built with [@wayuse/build](https://www.npmjs.com/package/@wayuse/build) installs the server and starts it with the container.

```
Usage: wayuse-server [options]
  -p, --port <port>    listen on this port (default: 9580)
  -c, --config <file>  read the generated configuration (default: /opt/wayuse/wayuse.config.json)
  --htdocs <dir>       serve public files from this directory (default: /opt/wayuse/htdocs)
  --env-file <file>    load environment variables from a file (repeatable)
  -v, --version        show the package version
  -h, --help           show this help
Environment:
  WAYUSE_JWT_PUBLIC_KEY  public key for verifying JWTs (required unless auth is false)
  WAYUSE_SCREEN_OUTPUTS  number of screens, 1 to 8 (default: screen.outputs)
```

The access log goes to STDERR, one line per response and without a time.

## TOKENS

Send `Authorization: Bearer <JWT>` with HTTP requests. `/ok` and static files are public.

Give the container the public key in `WAYUSE_JWT_PUBLIC_KEY`. Keep the private key with the token issuer.

```sh
mkdir -p -m 700 ~/.config/wayuse
npx wayuse jwt keygen -o ~/.config/wayuse/sign.env
npx wayuse --profile sign jwt public-key -o ~/.config/wayuse/server.env
docker run --env-file ~/.config/wayuse/server.env ... my-wayuse
```

See [Tokens](https://github.com/kawanet/wayuse/blob/main/docs/tokens.md) for key generation and signing.

## HTDOCS

Open `/` to reach the [console](https://github.com/kawanet/wayuse/blob/main/docs/console.md) at `/console/`.
The server serves static files from `--htdocs`, which defaults to `/opt/wayuse/htdocs`.

## LICENSES

This package is under the MIT license, but for what it carries of others:

- The key tables are made from X.Org's keysymdef.h and from keycodemapdb, the latter under its BSD license. Their notices are in [assets/LICENSE.xorgproto](assets/LICENSE.xorgproto) and [assets/LICENSE.keycodemapdb](assets/LICENSE.keycodemapdb).

## SEE ALSO

- https://github.com/kawanet/wayuse
