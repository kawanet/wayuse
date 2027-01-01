/** https://github.com/kawanet/wayuse */

export {} // external module indicator

export declare namespace WayuseBuild {

    /** The default export of wayuse.config.ts. Every item may be left out. */
    interface Config {
        /** Where the build directory is written. */
        output?: OutputConfig
        /** How Docker builds the image and runs it. */
        docker?: DockerConfig
        /** Properties of devcontainer.json, for output.runner "devcontainer". Each replaces the one of its name that a build writes. */
        devcontainer?: Record<string, unknown>
        /** Node.js in the image. */
        node?: NodeConfig
        /** Applications in the image. One without a key is not installed. */
        apps?: AppsConfig
        /** IANA time zone of the whole container, such as "Asia/Tokyo". Default: the one of the host that builds, or "Etc/UTC" for a host with none. */
        timezone?: string
        /** The user the container runs as. */
        user?: UserConfig
        /** The screens of the container. */
        screen?: ScreenConfig
        /** Additional apt packages, fonts among them. */
        packages?: string[]
        /** `false` allows anonymous HTTP access and disables JWT-protected WebSockets. */
        auth?: AuthConfig | false
        /** The console's pages. `false` leaves the console out of the image, which then has the API alone. */
        console?: ConsoleConfig | false
        /** Enable direct commands, named commands or SSH independently. All are off by default. */
        terminal?: TerminalConfig
    }

    interface OutputConfig {
        /** The build directory to write, from the current directory. `--dir` of the command comes ahead of it, and one of the two is required. */
        dir?: string
        /** What runs the image: "compose" for Docker Compose, "sh" for the shell scripts, or "devcontainer" for a dev container. A build writes the files of that one alone. Default: "compose". */
        runner?: "compose" | "sh" | "devcontainer"
    }

    interface DockerConfig {
        /** The image to build on, as FROM of a Dockerfile takes it, such as "debian:trixie". Default: "ubuntu:26.04". */
        from?: string
        /** Environment variables of the container, such as {EDITOR: "vim"}. A string is baked into the image, so no secrets. With true, the runner passes the host's value as the container starts. Default: WAYUSE_JWT_PUBLIC_KEY and WAYUSE_SCREEN_OUTPUTS with true. auth: false leaves the key out, and screen.outputs: 0 the number. Given, it replaces the default. */
        env?: Record<string, string | true>
        /** The ports the host publishes, each as `docker run -p` takes it, such as "0.0.0.0:9580:9580". Default: ["127.0.0.1:9580:9580"], the server for this host alone. */
        ports?: string[]
        /** The host name in the container, such as "myhost-wayuse". Default: the id of the container. Not with uts. */
        hostname?: string
        /** "host" gives the container the host name of the host, as `docker run --uts=host` does. Not with hostname. */
        uts?: "host"
        /** The size of /dev/shm, such as "1g", as `docker run --shm-size` gives it. Default: enough for the screens at their largest. */
        shmSize?: string
        /** The Docker volume name for the user's home. Default: `<project>_home_<user>`. */
        homeVolume?: string
        /** Where the container has the directory of the configuration, such as "/workspaces/myproject". Its server, terminal and applications start there. Default: none, and they start in the home. */
        workspaceFolder?: string
        /** Binds of the host into the container, each as `docker run -v` takes it, such as "./data:/data:ro". A path from ./ or ../ starts at the directory of the configuration. Default: none. */
        volumes?: string[]
        /** Binds of the host into the container, each as `docker run --mount` takes it, such as "type=bind,source=./data,target=/data,readonly". The paths are the same as of volumes. Default: none. */
        mounts?: string[]
    }

    interface NodeConfig {
        /** A full version such as "24.11.1", or "none" where the image of docker.from has Node.js. Ranges and aliases are refused. Default: the Node.js that runs @wayuse/build. */
        version?: string
    }

    interface AppsConfig {
        chrome?: ChromeConfig
        desktop?: DesktopConfig
        firefox?: FirefoxConfig
        opencode?: OpencodeConfig
        redir?: RedirConfig
        vscode?: VscodeConfig
    }

    interface ChromeConfig {
        /** Default: "stable". */
        channel?: "stable" | "beta" | "unstable"
        /** Environment variables for the Chrome process alone. One of the same name in docker.env or `docker run -e` wins. They are baked into the image, so no secrets. */
        env?: Record<string, string>
        /** Chrome's managed policies, under Chrome's own names. Given, they replace the defaults, which keep Chrome to one profile. */
        policies?: Record<string, unknown>
        /** Chrome's User-Agent. Default: Chrome's own. It is baked into the image, and no variable of the container changes it. */
        userAgent?: string
        /** Devices for `chrome open --hold-window --device <name>`, by name. Default: none. */
        devices?: Record<string, ChromeDeviceConfig>
    }

    /** A device that chrome open --hold-window can be. The items have CDP's own names, and go to it as they are. */
    interface ChromeDeviceConfig {
        /** The page's size in CSS pixels, from 320. Given together. */
        width?: number
        height?: number
        /** The page's devicePixelRatio, from 1 to 4. No side of a capture may exceed 16384 device pixels. */
        deviceScaleFactor?: number
        /** The page is laid out as on a phone. */
        mobile?: boolean
        userAgent?: string
        /** Languages for the Accept-Language header and navigator.languages, as "ja,en-US". Chrome adds the q weights. */
        acceptLanguage?: string
        /** What navigator.platform returns. */
        platform?: string
        /** The User-Agent Client Hints. It needs userAgent. */
        userAgentMetadata?: UserAgentMetadata
    }

    interface UserAgentMetadata {
        brands?: UserAgentBrandVersion[]
        fullVersionList?: UserAgentBrandVersion[]
        platform: string
        platformVersion: string
        architecture: string
        model: string
        mobile: boolean
        bitness?: string
        formFactors?: string[]
    }

    interface UserAgentBrandVersion {
        brand: string
        version: string
    }

    /** A launcher of desktop applications on every screen. Whoever has a token can run commands through it, as with terminal. It has no items yet: give {}. */
    type DesktopConfig = Record<string, never>

    interface FirefoxConfig {
        /** Firefox's policies, under Firefox's own names. Given, they replace the defaults, which skip the tour of the first start and the question about the default browser. */
        policies?: Record<string, unknown>
    }

    /** The web UI of opencode, on a port of its own. Whoever has a token can run commands through it, as with terminal. It has no items yet: give {}. */
    type OpencodeConfig = Record<string, never>

    /** VS Code for the web, on a port of its own. Whoever has a token can run commands through it, as with terminal. It has no items yet: give {}. */
    type VscodeConfig = Record<string, never>

    interface RedirConfig {
        /** The ports to listen on, each with where it forwards to, such as {8787: "host.docker.internal:8787"}. Without one, redir is not installed. */
        ports?: Record<number, string>
    }

    interface UserConfig {
        /** The name of the user, whose home is /home/<name>. Default: "wayuse". */
        name?: string
        /** The uid of the user, to match the owner of a directory the host mounts. Default: the one of the user that builds, or 1000 for one below it. */
        uid?: number
        /** Allow passwordless sudo for this user. Default: false. */
        sudo?: boolean
    }

    interface ScreenConfig {
        /** The number of screens, HEADLESS-1 and up: 1 to 8. `docker run -e WAYUSE_SCREEN_OUTPUTS` wins, in the same range. 0 builds an image without a screen, which cannot have one later. Default: 1. */
        outputs?: number
        /** The size a screen has until a client resizes it. Default: 1280. */
        width?: number
        /** Default: 960. */
        height?: number
        /** The smallest size a client may resize a screen to. Default: 500, the narrowest window that Chrome makes. */
        minWidth?: number
        /** Default: 500. */
        minHeight?: number
        /** The largest size a client may resize a screen to. A larger screen takes more of /dev/shm. Default: 1920. */
        maxWidth?: number
        /** Default: 1920. */
        maxHeight?: number
        /** The background color of every screen, in the form "#RRGGBB". Default: "#94B5FF". */
        bgColor?: string
    }

    interface AuthConfig {
        /** The `aud` a token must carry. Default: "wayuse". */
        audience?: string
    }

    interface ConsoleConfig {
        /** Whether the console has the API Tools page. Default: true. */
        apiTools?: boolean
        /** Where the entry sends a visitor without a token, on the console's own origin. The path to come back to is added at its end. Default: the entry asks for a token. */
        signIn?: string
        /** What the pages show where their HTML has {{name}}: `icon` and `title` in the header. A value is text, and anyone can read it in the page. */
        vars?: Record<string, string>
        /** Whether the scripts of the pages, and the packages they load, are made small with terser. Default: true. */
        terser?: boolean
    }

    interface RunConfig {
        /** A command line in the image, interpreted by /bin/sh. */
        command: string
        /** Shown beside the name in the console and by wayuse run. */
        description?: string
    }

    interface SshConfig {
        /** Whether sessions start with the server's environment and directory. A command= of authorized_keys then has no effect. Default: false. */
        inheritContext?: boolean
        /** Public keys that SSH lets in, as text of authorized_keys lines. Each item may hold several lines. */
        authorizedKeys?: string[]
    }

    interface TerminalConfig {
        /** Set to {} to allow arbitrary commands through /exec. */
        exec?: Record<string, never>
        /** Set to {} for SSH with public key authentication through /ssh. */
        ssh?: SshConfig
        /** Named commands for the console and wayuse run. */
        run?: Record<string, RunConfig>
    }

    interface CLIOptions {
        /** The arguments as the executable gets them: process.argv.slice(2). `wayuse build` gives those after `build`. */
        args: string[]
    }
}

/** Returns the configuration as given. It only brings the types to wayuse.config.ts. */
export declare function defineConfig(config: WayuseBuild.Config): WayuseBuild.Config

/** Runs the command line once per process and resolves to its exit code. The caller ends the process. */
export declare function CLI(options: WayuseBuild.CLIOptions): Promise<number>
