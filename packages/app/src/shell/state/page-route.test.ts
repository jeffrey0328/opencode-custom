import { expect, test } from "bun:test"
import { pageRoutePath, parsePageRoute } from "./page-route"

test.each([
  ["@acme/stats:main", "a b"],
  ["acme", "100%"],
  ["x/y", "p/q"],
])("a page route round-trips the ids %s and %s", (plugin, page) => {
  expect(parsePageRoute(pageRoutePath(plugin, page).split("/").filter(Boolean))).toEqual({ plugin, page })
})

test("a malformed escape keeps its raw text and does not throw", () => {
  expect(parsePageRoute(["plugin", "%", "board"])).toEqual({ plugin: "%", page: "board" })
})
