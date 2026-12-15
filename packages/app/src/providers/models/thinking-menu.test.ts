import { describe, expect, test } from "bun:test"
import { defaultThinkingVariant, thinkingLevelLabelKey, thinkingMenu } from "./thinking-menu"

describe("thinking menu", () => {
  test("shows a switch and levels only while enabled", () => {
    const variants = ["none", "low", "medium", "high"]
    expect(thinkingMenu(variants, undefined)).toEqual([
      { type: "switch" },
      { type: "level", value: "low" },
      { type: "level", value: "medium" },
      { type: "level", value: "high" },
    ])
    expect(thinkingMenu(variants, "none")).toEqual([{ type: "switch" }])
  })

  test("handles toggle, fixed and unsupported models", () => {
    expect(thinkingMenu(["none", "thinking"], undefined)).toEqual([{ type: "switch" }])
    expect(thinkingMenu(["high", "max"], undefined)).toEqual([
      { type: "level", value: "high" },
      { type: "level", value: "max" },
    ])
    expect(thinkingMenu([], undefined)).toEqual([])
    expect(thinkingMenu(["none"], undefined)).toEqual([])
  })

  test("names each strength and leaves a custom variant alone", () => {
    expect(thinkingLevelLabelKey("xhigh")).toBe("model.thinking.level.xhigh")
    expect(thinkingLevelLabelKey("max")).toBe("model.thinking.level.max")
    expect(thinkingLevelLabelKey("balanced")).toBeUndefined()
  })

  test("chooses medium or the lower middle level", () => {
    expect(defaultThinkingVariant(["none", "low", "medium", "high"])).toBe("medium")
    expect(defaultThinkingVariant(["high", "max"])).toBe("high")
    expect(defaultThinkingVariant(["low", "high", "max"])).toBe("high")
    expect(defaultThinkingVariant(["none", "thinking"])).toBe("thinking")
    expect(defaultThinkingVariant([])).toBeUndefined()
  })
})
