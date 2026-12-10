import { expect, test } from "bun:test"
import { pluginSharedModules, pluginWindowModules } from "../src/gui/modules"

const skill = await Bun.file(new URL("../../core/src/plugin/skill/extend.md", import.meta.url)).text()

test("the extend skill lists exactly the modules a GUI bundle may import", () => {
  const start = skill.indexOf("- **Imports.**")
  const end = skill.indexOf("Any other", start)

  if (start === -1 || end === -1)
    throw new Error(
      "extend.md: the `- **Imports.**` bullet or its `Any other` sentence changed; update this test to match",
    )

  const listed = [...skill.slice(start, end).matchAll(/`([^`]+)`/g)].map((match) => match[1]).toSorted()
  const allowed = [...pluginSharedModules, ...pluginWindowModules].toSorted()

  expect(listed).toEqual(allowed)
})
