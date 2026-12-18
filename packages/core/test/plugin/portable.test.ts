import { describe, expect, test } from "bun:test"
import path from "node:path"
import { PluginPortable } from "@opencode/core/plugin/portable"
import { tmpdir } from "../fixture/tmpdir"

const writeFiles = (root: string, files: Record<string, string>) =>
  Promise.all(Object.entries(files).map(([file, text]) => Bun.write(path.join(root, file), text)))

describe("PluginPortable.manifest", () => {
  test("portable plugin: recognizes manifests", async () => {
    await using tmp = await tmpdir()
    const standard = path.join(tmp.path, "standard")
    const blackbean = path.join(tmp.path, "blackbean")
    const codex = path.join(tmp.path, "codex")
    const claude = path.join(tmp.path, "claude")
    const priority = path.join(tmp.path, "priority")
    const fallback = path.join(tmp.path, "fallback")
    await writeFiles(tmp.path, {
      "standard/plugin.json": JSON.stringify({
        $schema: "https://agent-plugins.org/schemas/plugin.json",
        name: "standard-pack",
      }),
      "blackbean/.blackbean-plugin/plugin.json": JSON.stringify({ name: "blackbean-pack", version: "1.0.0" }),
      "codex/.codex-plugin/plugin.json": JSON.stringify({ name: "codex-pack", version: "2.0.0" }),
      "claude/.claude-plugin/plugin.json": JSON.stringify({ name: "claude-pack", version: "3.0.0" }),
      "priority/plugin.json": JSON.stringify({
        $schema: "https://agent-plugins.org/schemas/plugin.json",
        name: "priority-standard",
      }),
      "priority/.claude-plugin/plugin.json": JSON.stringify({ name: "priority-claude", version: "1.0.0" }),
      "fallback/plugin.json": JSON.stringify({ name: "fallback-root" }),
      "fallback/.codex-plugin/plugin.json": JSON.stringify({ name: "fallback-codex", version: "1.0.0" }),
    })

    expect(await PluginPortable.manifest(standard)).toEqual({
      name: "standard-pack",
      version: "https://agent-plugins.org/schemas/plugin.json",
      file: path.join(standard, "plugin.json"),
      kind: "standard",
    })
    expect(await PluginPortable.manifest(blackbean)).toEqual({
      name: "blackbean-pack",
      version: "1.0.0",
      file: path.join(blackbean, ".blackbean-plugin/plugin.json"),
      kind: "blackbean",
    })
    expect(await PluginPortable.manifest(codex)).toEqual({
      name: "codex-pack",
      version: "2.0.0",
      file: path.join(codex, ".codex-plugin/plugin.json"),
      kind: "codex",
    })
    expect(await PluginPortable.manifest(claude)).toEqual({
      name: "claude-pack",
      version: "3.0.0",
      file: path.join(claude, ".claude-plugin/plugin.json"),
      kind: "claude",
    })
    // The root file outranks every tool directory.
    expect(await PluginPortable.manifest(priority)).toMatchObject({ name: "priority-standard", kind: "standard" })
    // A root file without the standard schema does not exist, so the next location decides.
    expect(await PluginPortable.manifest(fallback)).toMatchObject({ name: "fallback-codex", kind: "codex" })
  })

  test("portable plugin: rejects invalid manifests", async () => {
    await using tmp = await tmpdir()
    await writeFiles(tmp.path, {
      "no-schema/plugin.json": JSON.stringify({ name: "no-schema", version: "1.0.0" }),
      "bad-schema/plugin.json": JSON.stringify({
        $schema: "https://example.com/schema.json",
        name: "bad-schema",
        version: "1.0.0",
      }),
      "broken-root/plugin.json": "{ not json",
      "array-root/plugin.json": "[]",
      "no-name/plugin.json": JSON.stringify({
        $schema: "https://agent-plugins.org/schemas/plugin.json",
        version: "1.0.0",
      }),
      "blackbean-no-version/.blackbean-plugin/plugin.json": JSON.stringify({ name: "blackbean-no-version" }),
      "blackbean-no-name/.blackbean-plugin/plugin.json": JSON.stringify({ version: "1.0.0" }),
      "codex-broken/.codex-plugin/plugin.json": "not json",
      "codex-broken/.claude-plugin/plugin.json": JSON.stringify({ name: "codex-broken-claude", version: "1.0.0" }),
    })

    const rejected = [
      "no-schema",
      "bad-schema",
      "broken-root",
      "array-root",
      "no-name",
      "blackbean-no-version",
      "blackbean-no-name",
      // A broken `.codex-plugin` file decides alone: the valid `.claude-plugin` file below it is not read.
      "codex-broken",
    ]
    for (const name of rejected) {
      expect(await PluginPortable.manifest(path.join(tmp.path, name))).toBeUndefined()
    }
    expect(await PluginPortable.manifest(path.join(tmp.path, "missing"))).toBeUndefined()
  })
})
