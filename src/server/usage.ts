// The text wayuse-server prints for --help. The build writes it into the README.

import {MAX_OUTPUTS} from "../screen/outputs.ts"
import {DEFAULT_CONFIG, DEFAULT_HTDOCS, DEFAULT_PORT} from "./defaults.ts"

export const SERVER_USAGE = `
Usage: wayuse-server [options]
  -p, --port <port>    listen on this port (default: ${DEFAULT_PORT})
  -c, --config <file>  read the generated configuration (default: ${DEFAULT_CONFIG})
  --htdocs <dir>       serve public files from this directory (default: ${DEFAULT_HTDOCS})
  -v, --version        show the package version
  -h, --help           show this help
Environment:
  WAYUSE_JWT_PUBLIC_KEY  public key for verifying JWTs (required unless auth is false)
  WAYUSE_SCREEN_OUTPUTS  number of screens, 1 to ${MAX_OUTPUTS} (default: screen.outputs)
`.trimStart()
