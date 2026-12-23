import { describe, expect, test } from "bun:test"
import { Schema } from "effect"
import { keptName, nextNames, visitorLabel, VisitorNames, type Visitor } from "./visitor-names"

const phone: Visitor = { id: "a1b2c3d4e5f6", name: "Clara's iPhone" }

const unnamed: Visitor = { id: "a1b2c3d4e5f6" }

describe("the name a device shows", () => {
  test.each([
    { case: "defaults to the device's own name", visitor: phone, names: {}, label: "Clara's iPhone" },
    { case: "shows the name this computer gave it", visitor: phone, names: { [phone.id]: "Work phone" }, label: "Work phone" },
    { case: "falls back to the id when the device has no name", visitor: unnamed, names: {}, label: "a1b2c3d4" },
  ])("$case", ({ visitor, names, label }) => {
    expect(visitorLabel(visitor, names)).toBe(label)
  })
})

describe("what a saved name keeps", () => {
  test.each([
    { case: "keeps a trimmed name", input: "  Work phone ", device: "Clara's iPhone", kept: "Work phone" },
    { case: "keeps a name when the device has none", input: "Office", device: undefined, kept: "Office" },
    { case: "keeps nothing for a blank name", input: "   ", device: "Clara's iPhone", kept: undefined },
    { case: "keeps nothing for the device's own name", input: "Clara's iPhone", device: "Clara's iPhone", kept: undefined },
  ])("$case", ({ input, device, kept }) => {
    expect(keptName(input, device)).toBe(kept)
  })
})

describe("the stored names", () => {
  test("saving a name shows it in place of the device's name", () => {
    const names = nextNames({}, phone.id, "Work phone")

    expect(names).toEqual({ [phone.id]: "Work phone" })
    expect(visitorLabel(phone, names)).toBe("Work phone")
  })

  test("restoring the device's name or removing the device clears only its entry", () => {
    const names = { [phone.id]: "Work phone", other: "Laptop" }

    expect(nextNames(names, phone.id, undefined)).toEqual({ other: "Laptop" })
    expect(visitorLabel(phone, nextNames(names, phone.id, undefined))).toBe("Clara's iPhone")
  })

  test("a restart reads back what was saved", () => {
    const saved = { names: { [phone.id]: "Work phone", other: "Laptop" } }
    const persisted = JSON.parse(JSON.stringify(saved))

    expect(Schema.decodeUnknownSync(VisitorNames)(persisted)).toEqual(saved)
  })
})
