# wayuse

A Wayland screen in a Docker container, shared by humans and AI agents.

Open Chrome from the CLI, watch it in the browser console, and take control of the same screen over VNC.
Run terminal commands, chat with opencode, or connect Puppeteer and Playwright through the same server.

[Quickstart](docs/quickstart.md) walks you through starting a container and capturing your first screenshot.

## PACKAGES

- [@wayuse/build](packages/build/README.md) generates a Dockerfile and launch files for Docker Compose, shell scripts or Dev Containers.
- [@wayuse/server](packages/server/README.md) serves the console, HTTP API and WebSocket connections.
- [wayuse](packages/wayuse/README.md) controls the container from the CLI or JavaScript.

## GUIDES

- [Configure the image](docs/configuration.md) and [run the container](docs/container.md).
- [Use the console](docs/console.md) and [launch terminal commands](docs/terminal.md).
- [Control Chrome](docs/chrome.md) from the CLI, the API or Puppeteer and Playwright.
- [Call the API](docs/api.md) over HTTP and WebSockets.
- [Connect over SSH and forward ports](docs/terminal.md#ssh).
- [Work with opencode](docs/opencode.md) in the browser.
- [Edit with VS Code](docs/vscode.md) in the browser.
- [Issue tokens](docs/tokens.md) and [switch servers with profiles](docs/profiles.md).

## SEE ALSO

- https://www.npmjs.com/package/@wayuse/build
- https://www.npmjs.com/package/@wayuse/server
- https://www.npmjs.com/package/wayuse
- https://github.com/kawanet/wayuse
