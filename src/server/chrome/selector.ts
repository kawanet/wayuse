// An element of the page by a CSS selector: the first that matches, as document.querySelector() has it.

import {HttpError} from "../http-error.ts"
import type {CDP} from "./cdp.ts"

const invalid = (selector: unknown) => new HttpError(400, `Invalid selector: ${JSON.stringify(selector)}`)

const notFound = (selector: string) => new HttpError(404, `Element not found: ${selector}`)

/** Where an element is, in CSS pixels, as getBoundingClientRect() has it. */
export interface Rect {
    x: number
    y: number
    width: number
    height: number
}

export const checkSelector = (selector: unknown): string | undefined => {
    if (selector == null) return
    if (typeof selector !== "string" || !selector.trim()) throw invalid(selector)
    return selector
}

// An element without a box, as by "display: none", has a rect of zeros, which would stand for the corner of the page.
const expressionOf = (selector: string): string => `(() => {
    const element = document.querySelector(${JSON.stringify(selector)})
    if (!element?.getClientRects().length) return {found: element != null}
    const {x, y, width, height} = element.getBoundingClientRect()
    return {found: true, rect: {x, y, width, height}}
})()`

export const readRect = async (cdp: CDP, sessionId: string, selector: string): Promise<Rect> => {
    const {result, exceptionDetails} = await cdp.send("Runtime.evaluate", {expression: expressionOf(selector), returnByValue: true}, sessionId)
    if (exceptionDetails) throw invalid(selector)
    const {found, rect} = result.value as {found: boolean, rect?: Rect}
    if (!found) throw notFound(selector)
    if (!rect) throw new HttpError(409, `Element is not shown: ${selector}`)
    return rect
}

/** The node of the element in CDP's DOM, which answers for a page whose script has stopped too. */
export const findNode = async (cdp: CDP, sessionId: string, rootId: number, selector: string): Promise<number> => {
    const {nodeId} = await cdp.send<{nodeId: number}>("DOM.querySelector", {nodeId: rootId, selector}, sessionId).catch(error => {
        throw /while querying/.test(error.message) ? invalid(selector) : error
    })
    // CDP answers 0 for none.
    if (!nodeId) throw notFound(selector)
    return nodeId
}
