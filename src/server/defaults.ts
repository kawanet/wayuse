// The values wayuse-server takes when an option is left out. @wayuse/build puts the files of an image at the same paths.

// Assigned to nothing at IANA and no development server's own, so it seldom meets another server on a host.
export const DEFAULT_PORT = 9580

// Where @wayuse/build puts the console in the image.
export const DEFAULT_HTDOCS = "/opt/wayuse/htdocs"

// Where @wayuse/build puts the resolved configuration in the image, outside what the server serves without a token.
export const DEFAULT_CONFIG = "/opt/wayuse/wayuse.config.json"

// Chrome listens on loopback inside the container alone.
export const DEFAULT_CDP_ORIGIN = "http://127.0.0.1:9222"

// So does opencode. Its start script gives it the port.
export const DEFAULT_OPENCODE_ORIGIN = "http://127.0.0.1:4096"

// Where the start script of opencode leaves the password for this server, under XDG_RUNTIME_DIR.
export const OPENCODE_PASSWORD_FILE = "opencode-password"

// Where the start script of VS Code leaves its connection token for this server, under XDG_RUNTIME_DIR.
export const VSCODE_TOKEN_FILE = "vscode-token"
