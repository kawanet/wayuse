import type {Context} from "hono"
import {HttpError} from "../http-error.ts"

/** The parameters a request takes: true is required, false is optional. */
export type Rules = Record<string, boolean>

/** What the check has made sure of: a required parameter is there. A value keeps the type it came with. */
export type Params<R extends Rules, V> =
    {[K in keyof R as R[K] extends true ? K : never]: NonNullable<V>} &
    {[K in keyof R as R[K] extends true ? never : K]?: V}

/** The rules of a published type, so that tsc tells when the two differ. */
export type RulesOf<T> = {[K in keyof T]-?: {} extends Pick<T, K> ? false : true}

/** The names of a JSON body. Only an object has them, and a spread would make "0" and "1" of a string or a list. */
export const paramsOf = (json: unknown): Record<string, unknown> => typeof json === "object" && !Array.isArray(json) ? {...json} : {}

// Ignored, a misspelled name would do something else than asked and still succeed. "_" is what a client adds to pass a cache.
export const checkParams = <V, const R extends Rules>(input: Record<string, V>, rules: R): Params<R, V> => {
    const unknown = Object.keys(input).find(name => name !== "_" && !Object.hasOwn(rules, name))
    if (unknown != null) throw new HttpError(400, `Unknown parameter: ${unknown}`)
    const missing = Object.keys(rules).find(name => rules[name] && input[name] == null)
    if (missing != null) throw new HttpError(400, `Missing parameter: ${missing}`)
    return input as Params<R, V>
}

/** The body of a POST or PUT. None of them takes a query. */
export const checkBody = async <const R extends Rules>(c: Context, rules: R): Promise<Params<R, unknown>> => {
    checkParams(c.req.query(), {})
    // A body that is not JSON is checked as an empty one, which names what is missing.
    return checkParams(paramsOf(await c.req.json().catch(() => undefined)), rules)
}
