// Makes a tab a device of the configuration, for as long as the CDP session lasts.

import type {WayuseClient} from "wayuse"
import type {CDP} from "./cdp.ts"
import type {TabSession} from "./tab-session.ts"

type Device = WayuseClient.ChromeDeviceConfig

/** Whether the device says how the page is laid out. */
export const hasMetrics = ({width, deviceScaleFactor, mobile}: Device): boolean => width != null || deviceScaleFactor != null || mobile != null

/** An item left out is Chrome's own, which CDP takes 0 for. */
export const setMetrics = (cdp: CDP, sessionId: string, {width = 0, height = 0, deviceScaleFactor = 0, mobile = false}: Device): Promise<unknown> =>
    cdp.send("Emulation.setDeviceMetricsOverride", {width, height, deviceScaleFactor, mobile}, sessionId)

// An empty userAgent leaves Chrome's own.
const sendAgent = (cdp: CDP, sessionId: string, {userAgent = "", acceptLanguage, platform, userAgentMetadata}: Device): Promise<unknown> =>
    cdp.send("Emulation.setUserAgentOverride", {userAgent, acceptLanguage, platform, userAgentMetadata}, sessionId)

/** Sets who the tab says it is, in its frames of other sites too. */
export const setUserAgent = async (tab: TabSession, device: Device): Promise<void> => {
    const {userAgent, acceptLanguage, platform} = device
    if (userAgent == null && acceptLanguage == null && platform == null) return
    await tab.setUp({enable: (cdp, sessionId) => [sendAgent(cdp, sessionId, device)]})
}
