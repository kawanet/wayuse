import type {WayuseClient} from "wayuse"
import {HttpError} from "../http-error.ts"
import {checkInteger} from "../utils/check-integer.ts"

type Screen = NonNullable<WayuseClient.Config["screen"]>

export interface SlotSize {
    width: number
    height: number
}

/** The size a request asks a screen to have, within the bounds of the image. */
export const checkSlotSize = (screen: Screen, width: unknown, height: unknown): SlotSize => {
    // One of the two alone leaves the aspect ratio open.
    if (width == null || height == null) throw new HttpError(400, "Specify both width and height")
    return {
        width: checkInteger("width", width, screen.minWidth, screen.maxWidth),
        height: checkInteger("height", height, screen.minHeight, screen.maxHeight),
    }
}
