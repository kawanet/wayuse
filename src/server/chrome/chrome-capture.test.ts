import assert from "node:assert/strict"
import {describe, it} from "node:test"
import {createSerializerByKey} from "../utils/serialize-by-key.ts"
import type {CDP} from "./cdp.ts"
import {type CaptureArea, captureChromeTab} from "./chrome-capture.ts"

const TITLE = "server/chrome/chrome-capture.test.ts"

describe(TITLE, () => {
    // Nothing listens at the origin, so a capture by another connection would fail.
    const setup = (failure?: Error) => {
        const sent: string[] = []
        const send = async (method: string, params: {expression?: string, clip?: {height: number}} = {}, sessionId?: string) => {
            if (method === "Target.attachToTarget") return {sessionId: "state"}
            if (method === "Runtime.evaluate" && sessionId === "state") return {result: {value: {visibilityState: "visible"}}}
            if (params.expression?.includes('querySelector("#')) {
                const height = Number(/"#h(\d+)"/.exec(params.expression)?.[1])
                return {result: {value: {found: true, rect: {x: 0, y: 200, width: 393, height}}}}
            }
            if (method === "Runtime.evaluate") {
                if (params.expression?.includes("scrollTo({left: 0, top: 300,")) sent.push("restore")
                return {result: {value: {width: 393, height: 852, scrollX: 0, scrollY: 300, devicePixelRatio: 2}}}
            }
            if (method === "Page.getLayoutMetrics") return {cssVisualViewport: {pageX: 0, pageY: 500, scale: 1, zoom: 1}, cssContentSize: {height: 6000}}
            if (method !== "Page.captureScreenshot") return {}
            sent.push(["capture", params.clip?.height].filter(Boolean).join(" "))
            if (failure) throw failure
            return {data: Buffer.from("jpeg").toString("base64")}
        }
        const cdp = {send, on: () => () => undefined} as unknown as CDP
        const holds = new Map([["T", {cdp, sessionId: "page", viewport: {width: 393, height: 852, scale: 2, mobile: true}}]])
        const deps = {cdpOrigin: "http://127.0.0.1:9", holds, withTab: createSerializerByKey()}
        const captureArea = (area?: CaptureArea) => captureChromeTab(deps, "T", area).then(String, error => error.message)
        const capture = (height?: number) => captureArea(height == null ? undefined : {height: {minHeight: height, maxHeight: height}})
        return {capture, captureArea, sent}
    }

    it("captures a held tab by the connection that holds it", async () => {
        const {capture, sent} = setup()
        assert.equal(await capture(), "jpeg")
        assert.deepEqual(sent, ["capture"])
    })

    it("restores the page after a capture beyond the viewport, and after a failure", async () => {
        for (const failure of [undefined, new Error("closed")]) {
            const {capture, sent} = setup(failure)
            assert.equal(await capture(1500), failure ? "closed" : "jpeg")
            assert.deepEqual(sent, ["capture 1500", "restore"])
        }
    })

    it("captures an element alone, and restores the page only if it is beyond the viewport", async () => {
        const {captureArea, sent} = setup()
        for (const selector of ["#h300", "#h2000"]) assert.equal(await captureArea({selector}), "jpeg")
        assert.equal(await captureArea({selector: "#h0"}), "Element is not shown: #h0")
        assert.deepEqual(sent, ["capture 300", "capture 2000", "restore"])
    })

    it("restores the page before the next capture of the tab", async () => {
        const {capture, sent} = setup()
        assert.deepEqual(await Promise.all([capture(1500), capture(1000), capture(600), capture()]), ["jpeg", "jpeg", "jpeg", "jpeg"])
        assert.deepEqual(sent, ["capture 1500", "restore", "capture 1000", "restore", "capture 600", "capture"])
    })
})
