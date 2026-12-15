import { expect, test } from "bun:test"
import type { ConfigEntry } from "@opencode/client/promise"
import { explicitlyHidden } from "./hidden-model"

test("only an explicit global hidden entry replaces a filtered selection", () => {
  const key = { providerID: "p", modelID: "a" }

  const entry = (visible: boolean): ConfigEntry => ({
    type: "document",
    info: { experimental: { model_list: { p: { a: { visible } } } } },
  })

  expect(explicitlyHidden([], key)).toBe(false)
  expect(explicitlyHidden([entry(false)], key)).toBe(true)
  expect(explicitlyHidden([entry(false), entry(true)], key)).toBe(false)
  expect(explicitlyHidden([{ type: "directory", path: "/repo" }, entry(false)], key)).toBe(false)
})
