import { expect, test } from "bun:test"
import { active, closed, preview, transition } from "./phone-palette-machine"

test("a live color never carries over to another row or a reopened picker", () => {
  const background = transition(closed, { type: "toggle", key: "background" })
  const drag = transition(background, { type: "preview", color: "#e6effb" })
  expect(preview(drag)).toBe("#e6effb")

  const accent = transition(drag, { type: "toggle", key: "accent" })
  expect(active(accent)).toBe("accent")
  expect(preview(accent)).toBeUndefined()
  expect(transition(accent, { type: "toggle", key: "accent" })).toBe(closed)

  const finished = transition(drag, { type: "finish" })
  expect(active(finished)).toBe("background")
  expect(preview(finished)).toBeUndefined()

  const reset = transition(drag, { type: "close" })
  expect(transition(reset, { type: "preview", color: "#000000" })).toBe(closed)
  expect(preview(transition(reset, { type: "toggle", key: "background" }))).toBeUndefined()
})
