// A WebSocket takes a reason of up to 123 bytes, and a character cut in two grows by up to two bytes.
export const closeReasonOf = (message: string): string => Buffer.from(message).subarray(0, 120).toString()
