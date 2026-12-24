# opencode

Use the web UI of [opencode](https://opencode.ai/) in the container, through the same server and the same sign-in as the console.

```ts
export default defineConfig({
    apps: {
        opencode: {},
    },
})
```

It needs [tokens](tokens.md) and the [console](console.md), so a build refuses it with `auth: false` or `console: false`.

## OPEN IT

Choose OpenCode in the header of the console, or open `/console/opencode/`.
The page signs the browser in to opencode and goes on to `/x/opencode/`.

You can bookmark `/x/opencode/` or a session in it. When the sign-in of opencode is no longer valid, the browser goes through `/console/opencode/` again and comes back.
Without a token of wayuse, it stops at the console's sign-in.

If the page says that opencode has not started or is not running, load it again a little later. The first start with a new home volume downloads opencode.

## THE PROGRAM

The container runs `opencode serve` in the home directory of its user, or in the [workspace folder](container.md#workspace-folder) when the configuration gives one.
Its first start installs opencode with the official installer, as `~/.opencode/bin/opencode`. The [home volume](container.md#home-volume) keeps the program, the sessions and the settings.

The `opencode` command in a terminal is the same program. Update it there, then restart the container.

```sh
npx wayuse exec bash -c '~/.opencode/bin/opencode upgrade'   # with terminal.exec enabled
```

Connect a model provider in the settings of opencode, or pass its API key when the container starts, e.g. `docker run -e ANTHROPIC_API_KEY`.

## THE SIGN-IN

opencode checks a token of its own, and knows nothing of the tokens of wayuse.

1. `/console/opencode/` calls `POST /app/opencode/pair` with the token of wayuse.
2. The server asks opencode for a pairing code, and returns it. The code works once, within 5 minutes.
3. The page opens `/x/opencode/#pair=<code>`. opencode trades the code for its own token, and keeps it in the browser.

The password of `opencode serve` is made when the container starts, and stays in the container.
A browser signs in again after the container restarts, and stays signed in when opencode alone does.

When opencode refuses a browser, the server sets a cookie that lasts a minute at most. It leads the next page load to `/console/opencode/`, and holds no token.

## WHO CAN USE IT

- opencode runs commands. Anyone with a token of wayuse can run them as the user of the container, even without `terminal`.
- A browser that has signed in keeps its access until the container restarts, even if its token of wayuse expires.
- `/x/opencode/` is on the origin of the console. A script there can read the token that the console keeps.
