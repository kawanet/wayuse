import {HttpError} from "../http-error.ts"

/** The value of a request, which must be an integer between the two. */
export const checkInteger = (name: string, value: unknown, min: number, max: number): number => {
    if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) {
        throw new HttpError(400, `Invalid ${name}: ${JSON.stringify(value)} (${min} to ${max})`)
    }
    return value as number
}
