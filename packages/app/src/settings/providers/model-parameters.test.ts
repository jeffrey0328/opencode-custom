import { expect, test } from "bun:test"
import type { ConfigEntry } from "@opencode/client/promise"
import { connectionModels } from "./model-parameters"

test("reads each connection's own models including an empty list", () => {
  const entries: ConfigEntry[] = [
    {
      type: "document",
      info: {
        experimental: {
          connection_models: {
            a: { provider: { list: { shared: { visible: true } }, models: { shared: { name: "A" } }, base_url: "a" } },
            b: { provider: { list: {}, models: {}, base_url: "b" } },
          },
        },
      },
    },
  ]

  expect(connectionModels(entries, "a", "provider")?.models?.shared?.name).toBe("A")
  expect(connectionModels(entries, "b", "provider")).toEqual({ list: {}, models: {}, base_url: "b" })
  expect(connectionModels(entries, "missing", "provider")).toBeUndefined()
  expect(connectionModels(entries, "a", "other")).toBeUndefined()
})
