// Makes a tab a device of the configuration, for as long as the tab is open.

import type {WayuseClient} from "wayuse"
import type {CDP} from "./cdp.ts"
import type {OpenedTab} from "./opened-tabs.ts"
import type {SharedCDP} from "./shared-cdp.ts"

type Device = WayuseClient.ChromeDeviceConfig

// An item left out is Chrome's own, which CDP takes 0 for. Without any, a layout set before is taken off.
const sendMetrics = (cdp: CDP, sessionId: string, {width, height, deviceScaleFactor, mobile}: Device): Promise<unknown> => {
    if (width == null && deviceScaleFactor == null && mobile == null) return cdp.send("Emulation.clearDeviceMetricsOverride", {}, sessionId)
    return cdp.send("Emulation.setDeviceMetricsOverride", {width: width ?? 0, height: height ?? 0, deviceScaleFactor: deviceScaleFactor ?? 0, mobile: mobile ?? false}, sessionId)
}

// An empty userAgent leaves Chrome's own.
const sendAgent = (cdp: CDP, sessionId: string, {userAgent = "", acceptLanguage, platform, userAgentMetadata}: Device): Promise<unknown> =>
    cdp.send("Emulation.setUserAgentOverride", {userAgent, acceptLanguage, platform, userAgentMetadata}, sessionId)

/** Sets the layout of the tab, and who it says it is, in its frames of other sites too. It takes the place of a device set before. */
export const setDevice = async (chrome: SharedCDP, tab: OpenedTab, device: Device): Promise<void> => {
    // The frames to come get what this share has set up, so the share of the device before ends.
    tab.device?.close()
    const share = tab.device = await chrome.attach(tab.targetId)
    await share.setUp({enable: (cdp, sessionId) => [sendAgent(cdp, sessionId, device)]})
    await sendMetrics(share, share.sessionId, device)
    const {width, height} = device
    tab.viewport = width == null ? undefined : {width, height: height!}
}
