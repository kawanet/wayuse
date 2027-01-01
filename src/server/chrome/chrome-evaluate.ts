import type {WayuseClient} from "wayuse"
import {HttpError} from "../http-error.ts"
import {withTimeout} from "../utils/with-timeout.ts"
import type {SharedCDP} from "./shared-cdp.ts"

type Result = WayuseClient.ChromeEvaluateResult

// A frozen page or a promise that never settles is not waited for longer. What runs in the page goes on.
const EVALUATE_TIMEOUT = 10000

export interface ExceptionDetails {
    /** "Uncaught", "Uncaught (in promise)" and so on. */
    text: string
    /** Where in the script it is, both counted from 0. */
    lineNumber?: number
    columnNumber?: number
    exception?: {description?: string, value?: unknown}
}

/**
 * One line for an exception of the page's script. Anything can be thrown, a string as well as an Error.
 */
export const exceptionMessageOf = ({text, exception, lineNumber, columnNumber}: ExceptionDetails): string => {
    const detail = exception?.description ?? JSON.stringify(exception?.value) ?? ""
    // For a rejected promise the text already ends in the exception's first line, which must not be said twice.
    const first = detail.split("\n")[0]
    const head = first && text.endsWith(first) ? text.slice(0, -first.length).trim() : text
    const message = `${head} ${detail}`.trim()
    // A syntax error has no stack, so its place in a script of many lines is added the way a stack writes one.
    return lineNumber == null || detail.includes("\n") ? message : `${message}\n    at <anonymous>:${lineNumber + 1}:${(columnNumber ?? 0) + 1}`
}

/**
 * Evaluates an expression in the tab's page as a user gesture, so that play() and window.open() are let through.
 */
export const evaluateChromeTab = (chrome: SharedCDP, targetId: string, expression: string): Promise<Result> => chrome.withSession(targetId, async tab => {
    // By value: the session may end with this call, and a reference to an object would not outlive it.
    const params = {expression, awaitPromise: true, returnByValue: true, userGesture: true}
    const evaluate = tab.send<{result: Result, exceptionDetails?: ExceptionDetails}>("Runtime.evaluate", params, tab.sessionId)
    const {result, exceptionDetails} = await withTimeout(evaluate, EVALUATE_TIMEOUT, `Evaluate timed out: ${targetId}`)

    // To CDP an exception is a success, and to the caller it is a wrong request.
    if (exceptionDetails) throw new HttpError(400, exceptionMessageOf(exceptionDetails))
    return result
})
