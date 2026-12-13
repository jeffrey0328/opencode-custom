import { expect, test } from "bun:test"
import { mkdir, writeFile } from "node:fs/promises"
import path from "node:path"
import { resolveConfigPath } from "../src/commands/handlers/mcp/add"
import { tmpdir } from "./fixture/tmpdir"

test("a project writes to .blackbean first and still sees legacy config files", async () => {
  await using root = await tmpdir()
  const project = root.path
  expect(await resolveConfigPath(project, { project: true })).toBe(path.join(project, ".blackbean", "opencode.json"))

  await mkdir(path.join(project, ".opencode"))
  await writeFile(path.join(project, ".opencode", "opencode.jsonc"), "{}")
  expect(await resolveConfigPath(project, { project: true })).toBe(
    path.join(project, ".opencode", "opencode.jsonc"),
  )

  await writeFile(path.join(project, "opencode.json"), "{}")
  expect(await resolveConfigPath(project, { project: true })).toBe(path.join(project, "opencode.json"))

  await mkdir(path.join(project, ".blackbean"))
  await writeFile(path.join(project, ".blackbean", "opencode.json"), "{}")
  expect(await resolveConfigPath(project, { project: true })).toBe(path.join(project, ".blackbean", "opencode.json"))
})

test("the global config root never nests a .blackbean directory", async () => {
  await using root = await tmpdir()
  await mkdir(path.join(root.path, ".blackbean"))
  await writeFile(path.join(root.path, ".blackbean", "opencode.json"), "{}")

  expect(await resolveConfigPath(root.path)).toBe(path.join(root.path, "opencode.json"))
})
