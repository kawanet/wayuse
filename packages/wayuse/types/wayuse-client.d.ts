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
            desktop?: DesktopConfig
            firefox?: FirefoxConfig
            opencode?: OpencodeConfig
            redir?: RedirConfig
            vscode?: VscodeConfig
        }
        timezone: string
        /** The user the container runs as. */
        user: {name: string, uid: number, sudo: boolean}
        /** The screens of the container. Present only in an image that has one. */
        screen?: {outputs: number, width: number, height: number, minWidth: number, minHeight: number, maxWidth: number, maxHeight: number, bgColor: string}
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
        /** The devices of chrome open --hold-window, by name. Present only when the configuration gives them. */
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

    /** A launcher of desktop applications on every screen. It has no items yet. */
    type DesktopConfig = Record<string, never>

    interface FirefoxConfig {
        /** Firefox's policies, as the image has them. */
        policies: Record<string, unknown>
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

    /** The body of POST /slot/:id/resize. */
    interface SlotResizeRequest {
        /** From screen.minWidth to screen.maxWidth of the configuration. */
        width: number
        /** From screen.minHeight to screen.maxHeight of the configuration. */
        height: number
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
        /** The name that a client gives to the tab while it holds it, such as "@phone". */
        name?: string
        /** When the server opened the tab, as "2027-01-31T09:00:00Z". Missing for a tab opened by hand or by a page, and after a restart of the server. */
        openedAt?: string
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

    /** A cookie Chrome sends to a tab's page. */
    interface ChromeCookie {
        name: string
        domain: string
        path: string
        /** When it ends, as "2027-01-31T09:00:00Z". A session cookie has none. */
        expires?: string
        httpOnly: boolean
        secure: boolean
        /** "Strict", "Lax" or "None", when the site set one. */
        sameSite?: string
    }

    interface ChromeCookieWithValue extends ChromeCookie {
        value: string
    }

    interface ChromeCookieList {
        data: ChromeCookie[]
    }

    /** "temporary" is a context the server made for one window. "other" is any it did not make, such as an incognito window. */
    type ChromeContext = "default" | "temporary" | "other"

    /** The body of PUT /app/chrome/tab/, which shows the URL on the whole screen. */
    interface ChromeOpenRequest {
        /** http:, https: or about: */
        url: string
        /** Default: the first slot. */
        slot?: string
        /** "temporary" shares no login and no cookie with any other window. Default: "default". */
        context?: "default" | "temporary"
        /** As ChromeWaitOptions has it, for the page that opens. */
        wait?: ChromeWaitOptions["wait"]
    }

    /** The body of POST /app/chrome/tab/, which opens one more window. */
    interface ChromeWindowRequest extends ChromeOpenRequest {
        /** The size of the page in the new window, without the tabs and address bar. Give it with height, within the image's screen bounds. Without them, the window fills an empty screen, and Chrome chooses on one with windows. */
        width?: number
        height?: number
    }

    interface ChromeWaitOptions {
        /** A lifecycle event of CDP's Page domain to answer after: "load", "networkAlmostIdle". Without one in 10 seconds, it is an error. A number is milliseconds, up to 60000. In a list, the first to come ends the wait. Default: the page is not waited for. */
        wait?: string | number | (string | number)[]
    }

    /**
     * The first message to the WebSocket at /app/chrome/hold, as JSON. It opens a new window, as POST /app/chrome/tab/ does.
     * The server answers with the ChromeTab, and closes the window as the WebSocket closes. As the tab closes, so does the WebSocket.
     */
    interface ChromeHoldRequest extends ChromeWindowRequest {
        /** A name for the tab while the WebSocket is open: "@" and letters, digits or any of ". _ - : +". The requests for a tab take it in place of the id. */
        tab?: string
        /** One of apps.chrome.devices, which the tab is while the WebSocket is open. Without width and height, the window has the device's. */
        device?: string
        /** Closes the window after these milliseconds. Default: no limit. */
        maxTime?: number
    }

    /** The query of capture.jpg. */
    interface ChromeCaptureOptions extends ChromeWaitOptions {
        /** The height to capture from where the page is scrolled to, in CSS pixels from 320. A range such as "960-4000" takes the rest of the page between the two. Either end may be left out. Default: what the tab shows. */
        height?: number | string
        /** A CSS selector, in place of the height. The first element that matches is captured, also where it is not on the screen. */
        selector?: string
    }

    /** The query of capture.html. */
    interface ChromeHtmlOptions extends ChromeWaitOptions {
        /** A CSS selector. Only the first element that matches is returned. Default: the whole page. */
        selector?: string
    }

    /** The body of POST /app/chrome/tab/:id/click. */
    type ChromeClickRequest = ChromeClickOptions & (ChromeClickPoint | ChromeClickElement)

    /** Where to click, in CSS pixels from the top left of what the tab shows, as getBoundingClientRect() has them. A fraction is fine. */
    interface ChromeClickPoint {
        x: number
        y: number
    }

    interface ChromeClickElement {
        /** A CSS selector. The click is at the center of the first element that matches, or of the part that is on the screen. */
        selector: string
    }

    interface ChromeClickOptions {
        /** In the notation of sway's bindsym: "button1" to "button3", with "shift+", "ctrl+", "mod1+" or "mod4+". Default: "button1". */
        button?: string
        /** As ChromeWaitOptions has it, for the page the click leads to. */
        wait?: ChromeWaitOptions["wait"]
    }

    /** The first message of the WebSocket at /app/chrome/inspect, as text, from the client. */
    interface ChromeInspectRequest {
        /** The id of the tab. */
        tab: string
        /**
         * Only the requests to these URLs. The query of a URL is left out, unless the pattern has a "?". Default: every request.
         * In this and in the other patterns, * stands for any characters and case does not matter. A pattern that can match nothing is refused.
         */
        url?: string[]
        /** The names of the headers to send. Default: none. */
        header?: string[]
        /** The names of the parameters of a URL to send. Default: none. */
        query?: string[]
        /** The Content-Types whose request bodies to send. Default: none. */
        req?: string[]
        /** The Content-Types whose response bodies to send. Default: none. */
        res?: string[]
        /** Ends after these milliseconds. Default: 10000. */
        maxTime?: number
        /** Ends once this many of the requests have a response or have failed. A redirect counts as a response. Default: no limit. */
        maxCount?: number
    }

    /** A message of the WebSocket at /app/chrome/inspect, as text, from the server. It has one of start, end, request, response and failure. */
    interface ChromeInspectMessage {
        /** When it happened, in milliseconds since the epoch. */
        time: number
        /** The number of the request, from 1. The start and the end have 0. */
        no: number
        /** The recording has begun, on the page of this URL. The fragment is left out. */
        start?: {
            /** It ends at the "?", if there is one. */
            url: string
            /** The parameters that the client chose. It is there when something comes after the "?" of the URL. */
            query?: [name: string, value: string][]
        }
        /** The recording has ended, and why: "max-time 5000", "max-count 1", or "detachedFromTarget" as the tab closes. ", 3/40 requests" follows: the url chose 3 of the 40 that the page sent. It is a text to show, and more may be added. */
        end?: {reason: string}
        request?: {
            method: string
            /** It ends at the "?", if there is one. */
            url: string
            /** The parameters that the client chose. It is there when something comes after the "?" of the URL. */
            query?: [name: string, value: string][]
            headers: [name: string, value: string][]
        }
        response?: {
            status: number
            /** Empty over HTTP/2 and HTTP/3, which have none. */
            statusText: string
            /** As Chrome names it, such as "http/1.1" or "h2". */
            protocol?: string
            headers: [name: string, value: string][]
            /** It came from the cache of Chrome. */
            cached?: boolean
        }
        /** Why there is no response, or not all of it, such as "net::ERR_CONNECTION_REFUSED". */
        failure?: string
        /** true: the next message is the body, as binary. false: the body was asked for, and Chrome does not have it. */
        body?: boolean
        /** The Content-Type of the body that comes next, with its charset if it has one. */
        contentType?: string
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
        /** Changes the size of the screen. The windows on it keep theirs. */
        resizeSlot(id: string, request: SlotResizeRequest): Promise<Slot>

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
        /** Shows the URL full screen, and closes every other window on the slot. */
        openChromeTab(request: ChromeOpenRequest): Promise<ChromeTab>
        /** Opens the URL in a new window, and keeps the others on the slot. With a size, the page of the window has it. */
        addChromeTab(request: ChromeWindowRequest): Promise<ChromeTab>
        /** Resolves to the tab as it was before it closed. */
        closeChromeTab(id: string): Promise<ChromeTab>
        /** A JPEG of what the tab shows. */
        captureChromeTab(id: string, options?: ChromeCaptureOptions): Promise<Uint8Array>
        /** The tab's DOM as it is now, as HTML without scripts, styles and what else a reader has no use for. */
        captureChromeHtml(id: string, options?: ChromeHtmlOptions): Promise<string>
        clickChromeTab(id: string, request: ChromeClickRequest): Promise<ChromeTab>
        /** The cookies Chrome sends to the tab's page, without their values. */
        getChromeCookies(id: string): Promise<ChromeCookie[]>
        /** Every cookie of the name, with its value. Rejects with a 404 when there is none. */
        getChromeCookie(id: string, name: string): Promise<ChromeCookieWithValue[]>
        /** Deletes every cookie of the name, and resolves to what they were. Rejects with a 404 when there is none. */
        deleteChromeCookie(id: string, name: string): Promise<ChromeCookie[]>
        /** Deletes every cookie Chrome sends to the tab's page, and resolves to what they were. */
        clearChromeCookies(id: string): Promise<ChromeCookie[]>
        /** Rejects with an ApiError of status 400 when the expression throws. With an event in options.wait it resolves after the page the expression leads to. */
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
