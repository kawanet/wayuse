import assert from "node:assert/strict"
import {describe, it} from "node:test"
import {blockOf, bodyBlockOf, messageBlockOf, requestLineOf, statusLineOf} from "./inspect-lines.ts"

const TITLE = "client/chrome/inspect-lines.test.ts"

describe(TITLE, () => {
    it("tells in the first line whether there is a query", () => {
        assert.equal(requestLineOf("GET", {url: "https://example.com/"}), "GET https://example.com/")
        assert.equal(requestLineOf("GET", {url: "https://example.com/?"}), "GET https://example.com/?")
        assert.equal(requestLineOf("GET", {url: "https://example.com/?", query: []}), "GET https://example.com/?...")
    })

    it("shows the status as curl does", () => {
        const response = {status: 200, statusText: "OK", protocol: "http/1.1", headers: []}
        assert.equal(statusLineOf(response), "< HTTP/1.1 200 OK")
        assert.equal(statusLineOf({...response, cached: true}), "< HTTP/1.1 200 OK (cache)")
        assert.equal(statusLineOf({...response, statusText: "", protocol: "h2"}), "< HTTP/2 200")
    })

    it("prints a text body on lines of its own, and tells the size of binary data", () => {
        assert.equal(bodyBlockOf(0, 7, "<", Buffer.from("日本語")), "日本語\n")
        assert.equal(bodyBlockOf(0, 7, "<", Buffer.from("a\nb\n")), "a\nb\n")
        assert.equal(bodyBlockOf(0, 7, "<", Buffer.alloc(0)), "")
        assert.equal(bodyBlockOf(0, 7, ">", Buffer.from([0, 1])), "1970-01-01T00:00:00.000Z 0007 > (binary 2 bytes)\n")
        assert.equal(bodyBlockOf(0, 7, "<", undefined), "1970-01-01T00:00:00.000Z 0007 < (no body)\n")
    })

    it("prints why it has ended as the server tells it", () => {
        assert.equal(messageBlockOf({time: 0, no: 0, end: {reason: "a later reason"}}), "1970-01-01T00:00:00.000Z 0000 (end) a later reason\n")
    })

    it("begins every line with the time and the number, and lets no control character through", () => {
        const time = Date.UTC(2026, 0, 2, 3, 4, 5, 60)
        assert.equal(blockOf(time, 7, ["? a=1", "? b=\x1b[2J\n"]), "2026-01-02T03:04:05.060Z 0007 ? a=1\n2026-01-02T03:04:05.060Z 0007 ? b=%1B[2J%0A\n")
    })

    it("prints a message with its headers and its body", () => {
        const head = "1970-01-01T00:00:00.000Z 0007"
        const headers: [string, string][] = [["x-id", "1"], ["x-id", "2"]]
        const query: [string, string][] = [["a", "1"], ["b", "日本"]]
        const request = {method: "POST", url: "https://example.com/?", query, headers}
        assert.equal(messageBlockOf({time: 0, no: 7, request, body: true}, Buffer.from("body")), `${head} POST https://example.com/?...\n${head} ? a=1\n${head} ? b=日本\n${head} > x-id: 1\n${head} > x-id: 2\nbody\n`)
        const response = {status: 200, statusText: "", protocol: "h2", headers}
        assert.equal(messageBlockOf({time: 0, no: 7, response, body: false}), `${head} < HTTP/2 200\n${head} < x-id: 1\n${head} < x-id: 2\n${head} < (no body)\n`)
        assert.equal(messageBlockOf({time: 0, no: 7}), "", "a message of a later server")
    })

    it("prints the name of the file instead of the body", () => {
        const head = "1970-01-01T00:00:00.000Z 0007"
        const request = {method: "POST", url: "https://example.com/", headers: []}
        assert.equal(messageBlockOf({time: 0, no: 7, request, body: true}, Buffer.from("body"), "0007.txt"), `${head} POST https://example.com/\n${head} > (saved 0007.txt)\n`)
        const response = {status: 200, statusText: "", protocol: "h2", headers: []}
        assert.equal(messageBlockOf({time: 0, no: 7, response, body: true}, Buffer.from("body"), "0007-a.txt"), `${head} < HTTP/2 200\n${head} < (saved 0007-a.txt)\n`)
    })
})
