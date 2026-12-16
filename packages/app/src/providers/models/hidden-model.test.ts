import { expect, test } from "bun:test"
import type { ConfigEntry } from "@opencode/client/promise"
import { hiddenOrRemoved } from "./hidden-model"

test("only an explicit global hidden entry replaces a filtered selection", () => {
  const key = { providerID: "p", modelID: "a" }

  const entry = (visible: boolean): ConfigEntry => ({
    type: "document",
    info: { experimental: { model_list: { p: { a: { visible } } } } },
  })

  expect(hiddenOrRemoved([], key)).toBe(false)
  expect(hiddenOrRemoved([entry(false)], key)).toBe(true)
  expect(hiddenOrRemoved([entry(false), entry(true)], key)).toBe(false)
  expect(hiddenOrRemoved([{ type: "directory", path: "/repo" }, entry(false)], key)).toBe(false)
})

test("recognizes a removed model only when its provider has a projected list", () => {
  const key = { providerID: "p", modelID: "a" }
  const empty: ConfigEntry = { type: "document", info: { experimental: { model_list: { p: {} } } } }

  const present: ConfigEntry = {
    type: "document",
    info: { experimental: { model_list: { p: { a: { visible: true } } } } },
  }

  expect(hiddenOrRemoved([], key)).toBe(false)
  expect(hiddenOrRemoved([empty], key)).toBe(true)
  expect(hiddenOrRemoved([present], key)).toBe(false)
})
