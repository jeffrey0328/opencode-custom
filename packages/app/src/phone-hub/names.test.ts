import { expect, test } from "bun:test"
import { Schema } from "effect"
import { DeviceNames, defaultPhoneName, nameFor, withName, withoutName } from "./names"

const study = { id: "dev_study", name: "书房电脑" }

test("the phone's default name is its model when the browser gives one, else its user agent's name", () => {
  expect(defaultPhoneName("Pixel 8", "Mozilla/5.0 (Linux; Android 14)")).toBe("Pixel 8")
  expect(defaultPhoneName("  ", "Mozilla/5.0 (Linux; Android 14)")).toBe("Android")
  expect(defaultPhoneName(undefined, "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)")).toBe("iPhone")
})

test("a computer shows its own name until the phone chooses one", () => {
  expect(nameFor({}, study)).toBe("书房电脑")
})

test("a chosen name is kept, and the computer's own name follows it when the chosen one is cleared", () => {
  const named = withName({}, study, "  客厅  ")
  expect(nameFor(named, study)).toBe("客厅")
  expect(nameFor(named, { ...study, name: "新的电脑名" })).toBe("客厅")
  expect(withName(named, study, "   ")).toEqual({})
  expect(nameFor(withName(named, study, "   "), study)).toBe("书房电脑")
})

test("a blank name or the computer's own name stores nothing", () => {
  expect(withName({}, study, "")).toEqual({})
  expect(withName({}, study, "书房电脑")).toEqual({})
})

test("removing a computer drops its chosen name and leaves the others", () => {
  const names = withName(withName({}, study, "客厅"), { id: "dev_office", name: "办公室电脑" }, "工位")
  expect(withoutName(names, study.id)).toEqual({ dev_office: "工位" })
})

test("the stored names come back the same after a reload", () => {
  const names = withName({}, study, "客厅")
  const reloaded = Schema.decodeUnknownSync(DeviceNames)(JSON.parse(JSON.stringify(names)))
  expect(nameFor(reloaded, study)).toBe("客厅")
})
