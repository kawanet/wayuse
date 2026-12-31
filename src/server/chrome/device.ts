// Makes a tab a device of the configuration, for as long as the CDP session lasts.

import type {WayuseClient} from "wayuse"
import type {CDP} from "./cdp.ts"

type Device = WayuseClient.ChromeDeviceConfig

/** Whether the device says how the page is laid out. */
export const hasMetrics = ({width, deviceScaleFactor, mobile}: Device): boolean => width != null || deviceScaleFactor != null || mobile != null

/** An item left out is Chrome's own, which CDP takes 0 for. */
export const setMetrics = (cdp: CDP, sessionId: string, {width = 0, height = 0, deviceScaleFactor = 0, mobile = false}: Device): Promise<unknown> =>
    cdp.send("Emulation.setDeviceMetricsOverride", {width, height, deviceScaleFactor, mobile}, sessionId)

/** Sets who the tab says it is, in its frames of other sites too. */
export const setUserAgent = async (cdp: CDP, page: string, {userAgent, acceptLanguage, platform, userAgentMetadata}: Device): Promise<void> => {
    if (userAgent == null && acceptLanguage == null && platform == null) return

    // An empty userAgent leaves Chrome's own.
    const params = {userAgent: userAgent ?? "", acceptLanguage, platform, userAgentMetadata}
    const set = (sessionId: string) => [
        cdp.send("Emulation.setUserAgentOverride", params, sessionId),
        cdp.send("Target.setAutoAttach", {autoAttach: true, waitForDebuggerOnStart: true, flatten: true}, sessionId),
    ]
    // A frame of another site has a session of its own, and is held until it has the User-Agent too. A session without a parent is a capture's.
    cdp.on("Target.attachedToTarget", ({sessionId}, parent) => {
        if (parent) void Promise.allSettled([...set(sessionId), cdp.send("Runtime.runIfWaitingForDebugger", {}, sessionId)])
    })
    await Promise.all(set(page))
}
