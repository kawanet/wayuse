// sshd gives each session a new environment. SetEnv hands it the server's one, which exec and run already have.

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/

/** The value of one SetEnv option. sshd reads only the first SetEnv it is given. */
export const sshSetEnvOf = (env: Record<string, string | undefined>): string => Object.entries(env)
    // TERM and the agent socket belong to the SSH client. The option has no way to carry a line break.
    .filter(([name, value]) => name !== "TERM" && name !== "SSH_AUTH_SOCK" && NAME.test(name) && value != null && !/[\r\n]/.test(value))
    .map(([name, value]) => `${name}="${value!.replace(/["\\]/g, "\\$&")}"`)
    .join(" ")
