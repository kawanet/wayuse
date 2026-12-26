/** https://github.com/kawanet/wayuse */

export {} // external module indicator

export declare namespace WayuseClient {

    /** The resolved configuration returned by the server, without named command lines. */
    interface Config {
        /** The @wayuse/build that filled in the defaults, and the file name of the configuration it read. */
        wayuse: {build: {version: string, config: string}}
        node: {version: string}
        /** The installed applications. A key is present only for an installed one. */
        apps: {
            chrome?: ChromeConfig
            opencode?: OpencodeConfig
            redir?: RedirConfig
            vscode?: VscodeConfig
        }
        timezone: string
        /** The user the container runs as. */
        user: {name: string, uid: number, sudo: boolean}
        /** The size a screen has until a client resizes it, and the bounds of a resize. */
        screen: {outputs: number, width: number, height: number, minWidth: number, minHeight: number, maxWidth: number, maxHeight: number}
        packages: string[]
        /** `false` allows anonymous HTTP access and disables JWT-protected WebSockets. */
        auth: AuthConfig | false
        /** Present only in an image that has the console. */
        console?: ConsoleConfig
        /** Present only in an image whose server runs commands. */
        terminal?: TerminalConfig
    }

    interface ChromeConfig {
        channel: "stable" | "beta" | "unstable"
        env: Record<string, string>
        /** Chrome's managed policies, as the image has them. */
        policies: Record<string, unknown>
        /** Chrome's User-Agent, as the image has it. Present only when the configuration gives one. */
        userAgent?: string
    }

    /** The web UI of opencode, on a port of its own. It has no items yet. */
    type OpencodeConfig = Record<string, never>

    /** VS Code for the web, on a port of its own. It has no items yet. */
    type VscodeConfig = Record<string, never>

    interface RedirConfig {
        ports: Record<number, string>
    }

    interface AuthConfig {
        /** The `aud` a token must carry. */
        audience: string
    }

    interface ConsoleConfig {
        /** false leaves the API Tools page out of the console. */
        apiTools?: boolean
        /** Where the entry sends a visitor without a token. Without it, the entry asks for one. */
        signIn?: string
    }

    interface TerminalConfig {
        /** Set to {} to allow arbitrary commands through /exec. */
        exec?: Record<string, never>
        /** Set to {} for SSH with public key authentication through /ssh. */
        ssh?: {inheritContext?: boolean}
        run?: Record<string, {description?: string}>
    }

    /** A screen: one sway output, HEADLESS-1 and up. */
    interface Slot {
        /** The name of the sway output, such as "HEADLESS-1". */
        id: string
        /** As `swaymsg -t get_outputs` and `get_tree` report them. */
        sway: {output: SwayOutput, windows: SwayWindow[]}
        /** The number of VNC clients now connected to the screen. null while its wayvnc does not answer, as when it is started again. */
        wayvnc: {clients: number} | null
    }

    interface SlotList {
        data: Slot[]
    }

    interface SwayOutput {
        name: string
        active: boolean
        /** The place among all outputs, which sway lays side by side. */
        rect: Rect
        current_workspace: string
    }

    interface SwayWindow {
        id: number
        app_id: string
        pid: number
        /** The title of the window. */
        name: string
        marks: string[]
        focused: boolean
        /** In the coordinates of all outputs, not of the window's own output. */
        rect: Rect
    }

    interface Rect {
        x: number
        y: number
        width: number
        height: number
    }

    /** The body of POST /slot/:id/click. */
    interface SlotClickRequest {
        /** A pixel of the slot's capture.png. */
        x: number
        y: number
        /** In the notation of sway's bindsym: "button1" to "button8", with "shift+", "ctrl+", "mod1+" or "mod4+". Default: "button1". */
        button?: string
    }

    /** A ticket that stands in for the token once, where a WebSocket cannot carry one. */
    interface AuthTicket {
        /** What the WebSocket offers as its subprotocols, as they are: ["v1.wayuse", "ticket.<UUID>"]. */
        protocols: string[]
        /** Seconds until an unused ticket expires. */
        expires_in: number
    }

    /** The first message of /run selects a named command and its terminal size. */
    interface RunRequest {
        run: string
        tty: ExecTty
    }

    /** The first message of /exec for a command given by the client. */
    interface ExecRequest {
        /** The program and its arguments, run as they are, without a shell. */
        command: string[]
        /** The directory the command starts in, as an absolute path. Default: that of the server. */
        cwd?: string
        /** Runs the command in a terminal of this size, rather than with pipes. */
        tty?: ExecTty
    }

    /** The size of a terminal, in characters. Each is from 1 to 65535. */
    interface ExecTty {
        cols: number
        rows: number
    }

    /** A later message of the WebSocket at /exec or /run, as text, from the client: the terminal is now this size. */
    interface ExecResize {
        tty: ExecTty
    }

    /** A later message of the WebSocket at /exec or /run, as text, either way: to hold back what the other side sends, or to let it go on. */
    interface ExecPause {
        /** true while the side that sends it cannot write out what comes as fast as it comes. */
        pause: boolean
    }

    /** A later message of the WebSocket at /exec or /run, as text, from the client: the end of the STDIN. */
    interface ExecEof {
        eof: true
    }

    /** The last message of the WebSocket at /exec or /run, as text: how the command ended. */
    interface ExecExit {
        /** The exit code. For a signal, 128 and its number, as a shell says it. */
        code: number
        /** The signal that ended the command, such as "SIGHUP". */
        signal?: string
        /** Why the command did not run. */
        message?: string
    }

    /** The text on the clipboard: "" when it is empty or holds no text. */
    interface Clipboard {
        text: string
    }

    /** A public key that SSH lets in. */
    interface SshKey {
        /** Such as "ssh-ed25519". */
        keytype: string
        /** As ssh-keygen -l prints it: "SHA256:...". */
        fingerprint: string
        comment: string
    }

    /** The load and the memory of the host. */
    interface Status {
        /** From node:os. The hostname is the host's when the container runs with --uts=host. */
        os: {machine: string, hostname: string, loadavg: number[], uptime: number, availableParallelism: number}
        meminfo: Meminfo
    }

    /** Lines of /proc/meminfo, in kB. */
    interface Meminfo {
        MemTotal: number
        MemFree: number
        MemAvailable: number
        SwapCached: number
        SwapTotal: number
        SwapFree: number
    }

    /** A tab of Chrome. Its id is the targetId of the Chrome DevTools Protocol. */
    interface ChromeTab {
        id: string
        target: {type: string, url: string, title: string, context: ChromeContext}
        /** The size alone: on Wayland Chrome does not know where its window is. */
        window: {windowId: number, bounds: {width: number, height: number, windowState: string}}
        /** The renderer has crashed, and the tab shows Chrome's error page. */
        crashed?: true
        /** Missing for a crashed tab and for a page that does not answer. A tab behind another is "hidden". readyState is "loading", "interactive" or "complete". */
        document?: {visibilityState: string, readyState: string}
        /** The sway window, known only for a window the server opened. */
        sway?: {id: number, output: string}
    }

    interface ChromeTabList {
        data: ChromeTab[]
    }

    /** "temporary" is a context the server made for one window. "other" is any it did not make, such as an incognito window. */
    type ChromeContext = "default" | "temporary" | "other"

    /** The body of PUT and POST /app/chrome/tab/. */
    interface ChromeOpenRequest {
        /** http:, https: or about: */
        url: string
        /** Default: the first slot. */
        slot?: string
        /** Within the image's screen bounds, given together with height. Default: the size in the image's configuration. */
        width?: number
        height?: number
        /** "temporary" shares no login and no cookie with any other window. Default: "default". */
        context?: "default" | "temporary"
        /** As ChromeWaitOptions has it, for the page that opens. */
        wait?: string
    }

    interface ChromeWaitOptions {
        /** A lifecycle event of CDP's Page domain to answer after: "load", "networkAlmostIdle". Default: the page is not waited for. */
        wait?: string
    }

    /** The body of POST /app/chrome/tab/:id/click. */
    interface ChromeClickRequest {
        /** A pixel of the tab's capture.jpg. */
        x: number
        y: number
        /** In the notation of sway's bindsym: "button1" to "button3", with "shift+", "ctrl+", "mod1+" or "mod4+". Default: "button1". */
        button?: string
        /** As ChromeWaitOptions has it, for the page the click leads to. */
        wait?: string
    }

    /** The result of the Protocol's Runtime.evaluate, by value: a DOM element or a function has none. */
    interface ChromeEvaluateResult {
        type: string
        subtype?: string
        value?: unknown
        description?: string
    }

    interface ChromeEvaluateResponse {
        result: ChromeEvaluateResult
    }

    /** A JPEG of what a tab shows. */
    interface ChromeCapture {
        jpeg: Uint8Array
        /** Where the page's main video is in the image, as "880x495+16-427", when it has one. */
        videoGeometry?: string
    }

    /** The token that signs a browser in to VS Code: "/?tkn=<token>" of VS Code. It works until the container restarts. */
    interface VscodeToken {
        token: string
    }

    /** A code that signs one browser in to opencode, once: "/auth/connect/<code>" of opencode. */
    interface OpencodePair {
        code: string
        /** Seconds until an unused code expires. */
        expires_in: number
    }

    /** The claims @wayuse/server reads. Any other claim passes through to GET /auth/me. */
    interface JwtClaims {
        /** Must equal auth.audience of the image's configuration. */
        aud: string
        /** Who the token was issued to. */
        sub: string
        /** Seconds since the epoch. */
        iat: number
        /** Seconds since the epoch. A token without it never expires. */
        exp?: number
        [name: string]: unknown
    }

    /** The claims to sign. iat is the current time unless given. */
    type JwtInput = Omit<JwtClaims, "iat"> & {iat?: number}

    /** An Ed25519 key pair, each key one line of base64: PKCS#8 for the private key, SPKI for the public key. */
    interface KeyPair {
        privateKey: string
        publicKey: string
    }

    interface ClientOptions {
        /** Where the server is reached, a path ahead of its routes included: "http://127.0.0.1:9580/". */
        url: string
        /** The JWT, or a function that returns the one to send with each request. */
        token?: string | (() => string | undefined | Promise<string | undefined>)
        /** Default: the global fetch. */
        fetch?: (input: URL, init?: RequestInit) => Promise<Response>
    }

    /** One method per API of @wayuse/server. Each rejects with an ApiError when the server refuses. */
    interface Client {
        /** Any path of the server with the token, as the response itself: a refusal is returned, not thrown. */
        fetch(path: string, init?: RequestInit): Promise<Response>

        /** The claims of the token, as the server reads them. */
        /** The claims of the token, or none of them from a server that asks for no token. */
        getMe(): Promise<Partial<JwtClaims>>
        getConfig(): Promise<Config>
        getSlots(): Promise<Slot[]>
        getSlot(id: string): Promise<Slot>
        /** A PNG of the whole screen. */
        captureSlot(id: string): Promise<Uint8Array>
        /** Closes every window on the screen. */
        clearSlot(id: string): Promise<Slot>
        /** Clicks whatever is at the pixel, Chrome's own address bar included. The window clicked takes the focus. */
        clickSlot(id: string, request: SlotClickRequest): Promise<Slot>
        /** Sends keys in the notation of sway's bindsym, separated by spaces: "ctrl+l .. ctrl+v .. Return". Two to ten dots pause for 100ms each. */
        keySlot(id: string, keys: string): Promise<Slot>

        /** A ticket that stands in for the token on one WebSocket. It names no screen: the URL below does. */
        createAuthTicket(): Promise<AuthTicket>
        /** Where a WebSocket connects, from a path relative to the server's URL: "wayvnc/HEADLESS-1". Of anything but plain path segments it throws. */
        wsUrlOf(path: string): string

        getClipboard(): Promise<string>
        /** Resolves to the text as read back. Pasting it is keySlot() with "ctrl+v". */
        setClipboard(text: string): Promise<string>
        /** Adds the one line of an OpenSSH public key file. Of a key that is there already it rejects with 409. */
        addSshKey(key: string): Promise<SshKey>
        getStatus(): Promise<Status>

        getChromeTabs(): Promise<ChromeTab[]>
        getChromeTab(id: string, options?: ChromeWaitOptions): Promise<ChromeTab>
        /** Closes every window on the slot, sets the screen to the size, and opens the URL in a window that fills it. */
        openChromeTab(request: ChromeOpenRequest): Promise<ChromeTab>
        /** Opens the URL in one more window of the size, over what is on the slot. */
        addChromeTab(request: ChromeOpenRequest): Promise<ChromeTab>
        /** Resolves to the tab as it was before it closed. */
        closeChromeTab(id: string): Promise<ChromeTab>
        captureChromeTab(id: string, options?: ChromeWaitOptions): Promise<ChromeCapture>
        /** The tab's DOM as it is now, as HTML without scripts, styles and what else a reader has no use for. */
        captureChromeHtml(id: string, options?: ChromeWaitOptions): Promise<string>
        clickChromeTab(id: string, request: ChromeClickRequest): Promise<ChromeTab>
        /** Rejects with an ApiError of status 400 when the expression throws. With options.wait it resolves after the page the expression leads to. */
        evaluateChromeTab(id: string, expression: string, options?: ChromeWaitOptions): Promise<ChromeEvaluateResult>

        pairOpencode(): Promise<OpencodePair>

        getVscodeToken(): Promise<VscodeToken>
    }

    interface CLIOptions {
        /** The arguments as the executable gets them: process.argv.slice(2). */
        args: string[]
        /** Where WAYUSE_URL, WAYUSE_JWT and the other variables are read from. Default: process.env. */
        env?: Record<string, string | undefined>
    }
}

/** Makes a new key pair. The private key stays with whoever signs, and the public key goes to the container. */
export declare function generateKeyPair(): WayuseClient.KeyPair

/** The public key that belongs to a private key. */
export declare function publicKeyOf(privateKey: string): string

/** Signs a JWT that @wayuse/server verifies with the public key. */
export declare function signJwt(claims: WayuseClient.JwtInput, privateKey: string): string

/** The server's answer when it is not a success: its status, and its message as the error's message. */
export declare class ApiError extends Error {
    status: number

    constructor(status: number, message: string)
}

/** A client of @wayuse/server on web standards alone, so the same code runs in Node.js and in a browser. */
export declare function createClient(options: WayuseClient.ClientOptions): WayuseClient.Client

/** Runs the command line once per process and resolves to its exit code. The caller ends the process. */
export declare function CLI(options: WayuseClient.CLIOptions): Promise<number>
