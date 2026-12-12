import { describe, expect, test } from "bun:test"
import { mobileHeaderKind } from "./mobile-header-kind"

describe("mobileHeaderKind", () => {
  test.each([
    ["home", "list"],
    ["session", "conversation"],
    ["draft", "conversation"],
    ["settings", "settings"],
    ["automations", "page"],
    ["page", "page"],
    ["connect", "page"],
    ["components", "page"],
  ] as const)("a %s route gets the %s header", (type, kind) => {
    expect(mobileHeaderKind({ type })).toBe(kind)
  })
})
