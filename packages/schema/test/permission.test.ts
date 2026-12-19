import { describe, expect, test } from "bun:test"
import { Schema } from "effect"
import { Permission } from "../src/permission.js"

describe("Permission.Reply", () => {
  const replies = ["once", "session", "always", "reject"] as const

  test("accepts once, session, always and reject", () => {
    for (const reply of replies) {
      expect(Schema.decodeUnknownSync(Permission.Reply)(reply)).toBe(reply)
    }
  })

  test("rejects values outside the reply contract", () => {
    for (const invalid of ["", "allow", "deny", "never", "forever", "Session", "always,once"]) {
      expect(() => Schema.decodeUnknownSync(Permission.Reply)(invalid)).toThrow()
    }
  })
})

describe("Permission.replied event", () => {
  const data = Permission.Event.Replied.data

  test("carries a session reply", () => {
    const event = Schema.decodeUnknownSync(data)({
      sessionID: "ses_test",
      requestID: "per_test",
      reply: "session",
    })
    expect(String(event.sessionID)).toBe("ses_test")
    expect(String(event.requestID)).toBe("per_test")
    expect(event.reply).toBe("session")
    expect(Schema.encodeSync(data)(event)).toEqual({
      sessionID: "ses_test",
      requestID: "per_test",
      reply: "session",
    })
  })

  test("keeps accepting every existing reply", () => {
    for (const reply of ["once", "session", "always", "reject"] as const) {
      expect(Schema.decodeUnknownSync(data)({ sessionID: "ses_test", requestID: "per_test", reply }).reply).toBe(
        reply,
      )
    }
  })

  test("rejects an unknown reply", () => {
    expect(() =>
      Schema.decodeUnknownSync(data)({ sessionID: "ses_test", requestID: "per_test", reply: "never" }),
    ).toThrow()
  })
})
