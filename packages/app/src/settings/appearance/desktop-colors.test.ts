import { describe, expect, test } from "bun:test"
import { defaultDesktopColors, readableOn, setDesktopColor } from "./desktop-colors"

describe("desktop colours", () => {
  test("light and dark defaults are the agreed palettes", () => {
    expect(defaultDesktopColors()).toEqual({
      light: { primary: "#f1f2f4", background: "#ffffff", highlight: "#3b3b3b", warning: "#c85a00" },
      dark: { primary: "#23211b", background: "#15140f", highlight: "#5fbf8a", warning: "#f0933a" },
    })
  })

  test("defaults are fresh objects, so a store that writes into one cannot change the next default", () => {
    const first = defaultDesktopColors()
    first.light.highlight = "#000000"
    expect(defaultDesktopColors().light.highlight).toBe("#3b3b3b")
  })

  test("a change saves only in its own mode and leaves the other mode and the original untouched", () => {
    const original = defaultDesktopColors()
    const changed = setDesktopColor(original, "dark", "highlight", "#ff0000")
    expect(changed.dark.highlight).toBe("#ff0000")
    expect(changed.light).toEqual(original.light)
    expect(original.dark.highlight).toBe("#5fbf8a")
  })

  test.each([
    ["#ffffff", "#000000"],
    ["#f1f2f4", "#000000"],
    ["#3b3b3b", "#ffffff"],
    ["#15140f", "#ffffff"],
    ["#5fbf8a", "#000000"],
    ["#000000", "#ffffff"],
  ])("text on %s is %s", (background, foreground) => {
    expect(readableOn(background)).toBe(foreground)
  })
})
