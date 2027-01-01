// The text wayuse-build prints for --help. The build writes it into the README.

export const BUILD_USAGE = `
Usage: wayuse-build [options]
  -c, --config <file>  read a configuration file (default: wayuse.config.ts, .mjs or .js)
  -d, --dir <dir>      write build files here (required unless output.dir is set)
  --runner <runner>    compose, sh or devcontainer (default: output.runner, or compose)
  -v, --version        show the package version
  -h, --help           show this help
`.trimStart()
