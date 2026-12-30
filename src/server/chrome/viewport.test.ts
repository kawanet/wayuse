import assert from "node:assert/strict"
import {describe, it} from "node:test"
import {HttpError} from "../http-error.ts"
import type {Rect} from "./selector.ts"
import {checkHeight, checkViewport, clipElement, clipPage, type PageLayout} from "./viewport.ts"

const TITLE = "server/chrome/viewport.test.ts"

const status = (code: number, message: RegExp) => (error: unknown): boolean => error instanceof HttpError && error.status === code && message.test(error.message)

const PAGE: PageLayout = {left: 0, top: 0, scrollX: 0, scrollY: 0, width: 400, height: 800, pageHeight: 1500, devicePixelRatio: 1, zoom: 1, pinch: 1}

describe(TITLE, () => {
    it("fills in the scale of a viewport, and tells a phone by its width", () => {
        assert.equal(checkViewport(undefined), undefined)
        assert.deepEqual(checkViewport({width: 743, height: 852}), {width: 743, height: 852, scale: 1, mobile: true})
        assert.deepEqual(checkViewport({width: 744, height: 1133, scale: 2.5}), {width: 744, height: 1133, scale: 2.5, mobile: false})
    })

    it("bounds a viewport by the smallest phone and by the pixels of its picture", () => {
        assert.equal(checkViewport({width: 320, height: 320})?.height, 320)
        assert.equal(checkViewport({width: 1280, height: 5461, scale: 3})?.height, 5461)
        assert.throws(() => checkViewport({width: 1280, height: 5462, scale: 3}), status(400, /^Invalid height: 5462 \(320 to 5461\)/))
        for (const width of [319, 16385, 390.5, "393", undefined]) assert.throws(() => checkViewport({width, height: 960}), status(400, /^Invalid width/), String(width))
        for (const scale of [0, 0.9, 4.1, -1, NaN, "2"]) assert.throws(() => checkViewport({width: 1280, height: 960, scale}), status(400, /^Invalid scale: .* \(1 to 4\)/), String(scale))
    })

    it("takes a height or a range of them, with either end left out", () => {
        const range = (height: string) => Object.values(checkHeight(height)!)
        assert.equal(checkHeight(undefined), undefined)
        assert.deepEqual(range("960"), [960, 960])
        assert.deepEqual(range("960-1920"), [960, 1920])
        assert.deepEqual(range("-1920"), [320, 1920])
        assert.deepEqual(range("960-"), [960, 16384])
        for (const height of ["", "0", "319", "-319", "1920-960", "960-16385", "320-640-960", "960.5", "tall"]) assert.throws(() => range(height), status(400, /^Invalid height/), height)
    })

    it("clips the rest of the page within the range, and within the pixels of its picture", () => {
        const heightOf = (height: string, page: Partial<PageLayout> = {}) => clipPage({...PAGE, ...page}, checkHeight(height)!).clip.height
        assert.equal(heightOf("960"), 960)
        assert.equal(heightOf("960-1920"), 1500)
        assert.equal(heightOf("960-1920", {top: 300}), 1200)
        assert.equal(heightOf("960-1920", {pageHeight: 700}), 960)
        assert.equal(heightOf("960-1920", {pageHeight: 5000}), 1920)
        assert.equal(heightOf("960-", {pageHeight: 9000, devicePixelRatio: 2}), 8192)
        assert.throws(() => heightOf("9000", {devicePixelRatio: 2}), status(400, /^Invalid height: 9000 \(320 to 8192\)/))
    })

    it("goes beyond the viewport only for what is not on the screen", () => {
        const page = {...PAGE, left: 10, top: 300}
        assert.deepEqual(clipPage(page, checkHeight("800")!), {clip: {x: 10, y: 300, width: 400, height: 800, scale: 1}, captureBeyondViewport: false})
        assert.deepEqual(clipPage(page, checkHeight("801")!), {clip: {x: 10, y: 300, width: 400, height: 801, scale: 1}, captureBeyondViewport: true})
    })

    it("clips what a phone shows of a page that is wider than it", () => {
        const viewport = {width: 400, height: 850}
        const shrunk = {...PAGE, top: 1000, width: 1600, height: 3400, pageHeight: 6000, devicePixelRatio: 2, pinch: 0.25}
        assert.deepEqual(clipPage(shrunk, checkHeight("600")!, viewport), {clip: {x: 0, y: 1000, width: 1600, height: 2400, scale: 0.25}, captureBeyondViewport: false})
        assert.deepEqual(clipPage(shrunk, checkHeight("960-")!, viewport), {clip: {x: 0, y: 1000, width: 1600, height: 5000, scale: 0.25}, captureBeyondViewport: true})

        // With initial-scale=1, the inner size is the same, but the page is not shrunk.
        assert.deepEqual(clipPage({...shrunk, pinch: 1}, checkHeight("850")!, viewport), {clip: {x: 0, y: 1000, width: 400, height: 850, scale: 1}, captureBeyondViewport: false})
    })

    it("clips an element, and goes beyond the viewport only for one that is not all on the screen", () => {
        const page = {...PAGE, top: 300, scrollY: 300}
        const clipOf = (rect: Partial<Rect>, layout: Partial<PageLayout> = {}) => clipElement({...page, ...layout}, {x: 10, y: 20, width: 100, height: 50, ...rect})
        assert.deepEqual(clipOf({}), {clip: {x: 10, y: 320, width: 100, height: 50, scale: 1}, captureBeyondViewport: false})
        assert.deepEqual(clipOf({x: 10.4, width: 100.2}), {clip: {x: 10, y: 320, width: 101, height: 50, scale: 1}, captureBeyondViewport: false})
        for (const rect of [{y: -20}, {y: 760}, {x: 310}]) assert.equal(clipOf(rect)?.captureBeyondViewport, true, JSON.stringify(rect))
        assert.equal(clipOf({height: 20000}, {devicePixelRatio: 2})?.clip.height, 8192)
        assert.deepEqual(clipOf({x: -30})?.clip, {x: 0, y: 320, width: 70, height: 50, scale: 1})
        for (const rect of [{width: 0}, {height: 0}, {x: -9999}]) assert.equal(clipOf(rect), undefined, JSON.stringify(rect))
    })

    it("clips an element at the size the screen shows it", () => {
        const viewport = {width: 400, height: 850}
        const shrunk = {...PAGE, width: 1600, height: 3400, pageHeight: 6000, devicePixelRatio: 2, pinch: 0.25}
        const rect = {x: 800, y: 3000, width: 800, height: 400}
        assert.deepEqual(clipElement(shrunk, rect, viewport), {clip: {...rect, scale: 0.25}, captureBeyondViewport: false})
        assert.deepEqual(clipElement({...PAGE, devicePixelRatio: 1.25, zoom: 1.25}, {x: 80, y: 40, width: 160, height: 80})?.clip, {x: 100, y: 50, width: 200, height: 100, scale: 1})
    })

    it("takes the same pixels of the screen at a zoom of the browser", () => {
        const page = {...PAGE, top: 700, width: 800, height: 600, pageHeight: 4000, devicePixelRatio: 1.25, zoom: 1.25}
        assert.deepEqual(clipPage(page, checkHeight("750")!), {clip: {x: 0, y: 875, width: 1000, height: 750, scale: 1}, captureBeyondViewport: false})
        assert.equal(clipPage(page, checkHeight("960-")!).clip.height, 4125)
        assert.equal(clipPage({...page, pageHeight: 20000}, checkHeight("960-")!).clip.height, 16384)
    })
})
