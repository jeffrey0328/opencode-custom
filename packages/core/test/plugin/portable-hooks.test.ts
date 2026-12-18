import { describe, expect, test } from "bun:test"
import path from "node:path"
import { PluginPortableHooks } from "@opencode/core/plugin/portable-hooks"
import { tmpdir } from "../fixture/tmpdir"

const writeFiles = (root: string, files: Record<string, string>) =>
  Promise.all(Object.entries(files).map(([file, text]) => Bun.write(path.join(root, file), text)))

const writeConfig = (pack: string, hooks: unknown) =>
  writeFiles(pack, { "hooks/hooks.json": JSON.stringify({ hooks }) })

describe("PluginPortableHooks.config", () => {
  test("portable hooks: reads five events, skips invalid groups and entries, and resolves commands", async () => {
    await using tmp = await tmpdir()
    const pack = path.join(tmp.path, "pack")
    await writeConfig(pack, {
      SessionStart: [
        { matcher: "[", hooks: [{ type: "command", command: 'node "with space.js" --flag', timeout: 5 }] },
        { hooks: [{ type: "command", command: ["${CLAUDE_PLUGIN_ROOT}/hooks/a.mjs", "x"] }] },
        { hooks: [{ type: "prompt", command: "ignored" }] },
        "not a group",
      ],
      UserPromptSubmit: [
        {
          hooks: [
            { type: "command", command: "./hooks/b.mjs" },
            { type: "command", command: "node ./hooks/c.mjs", timeout: 0 },
            { type: "command", command: "node ./hooks/c.mjs", timeout: -1 },
            { type: "command", command: "node ./hooks/c.mjs", timeout: "5" },
            { type: "command", command: [] },
            { type: "command", command: ["./hooks/x.mjs", 1] },
          ],
        },
      ],
      PreToolUse: [
        { matcher: "^shell$", hooks: [{ type: "command", command: ["node", "./hooks/d.mjs"] }] },
        { matcher: "[", hooks: [{ type: "command", command: ["node", "ignored.mjs"] }] },
        { matcher: "", hooks: [{ type: "command", command: "node ./hooks/e.mjs" }] },
        { matcher: "^edit$", hooks: [{ type: "command", command: ["./hooks/../../outside.mjs"] }] },
        { matcher: "^read$", hooks: [{ type: "command", command: [".."] }] },
      ],
      PostToolUse: [{ hooks: [{ type: "command", command: ["node", "post.mjs"] }] }],
      SessionEnd: [
        { matcher: "ignored", hooks: [{ type: "command", command: ["node", "$HOME/*.js", "a b"] }] },
        { matcher: 1, hooks: [{ type: "command", command: ["node", "bad-matcher-type.mjs"] }] },
      ],
      Notification: [{ hooks: [{ type: "command", command: ["node", "ignored-event.mjs"] }] }],
      UserPromptSubmitted: [{ hooks: [{ type: "command", command: ["node", "ignored-case.mjs"] }] }],
    })

    const config = await PluginPortableHooks.config(pack)
    expect(config).toEqual([
      {
        event: "SessionStart",
        matcher: undefined,
        command: ["node", "with space.js", "--flag"],
        timeout: 5,
      },
      {
        event: "SessionStart",
        matcher: undefined,
        command: [`${pack}/hooks/a.mjs`, "x"],
        timeout: 60,
      },
      {
        event: "UserPromptSubmit",
        matcher: undefined,
        command: [path.join(pack, "hooks/b.mjs")],
        timeout: 60,
      },
      {
        event: "PreToolUse",
        matcher: "^shell$",
        command: ["node", path.join(pack, "hooks/d.mjs")],
        timeout: 60,
      },
      {
        event: "PreToolUse",
        matcher: undefined,
        command: ["node", path.join(pack, "hooks/e.mjs")],
        timeout: 60,
      },
      {
        event: "PostToolUse",
        matcher: undefined,
        command: ["node", "post.mjs"],
        timeout: 60,
      },
      {
        event: "SessionEnd",
        matcher: undefined,
        command: ["node", "$HOME/*.js", "a b"],
        timeout: 60,
      },
    ])
  })

  test("portable hooks: returns no hooks for missing or malformed config without throwing", async () => {
    await using tmp = await tmpdir()
    const broken = path.join(tmp.path, "broken")
    await writeFiles(tmp.path, {
      "missing/README.md": "no hooks",
      "invalid-json/hooks/hooks.json": "{ not json",
      "array/hooks/hooks.json": "[]",
      "hooks-array/hooks/hooks.json": JSON.stringify({ hooks: [] }),
      "hooks-null/hooks/hooks.json": JSON.stringify({ hooks: null }),
      "hooks-string/hooks/hooks.json": JSON.stringify({ hooks: "nope" }),
      "null-root/hooks/hooks.json": "null",
      "broken/hooks/hooks.json": JSON.stringify({ hooks: { SessionStart: "not an array" } }),
    })

    for (const name of ["missing", "invalid-json", "array", "hooks-array", "hooks-null", "hooks-string", "null-root"]) {
      expect(await PluginPortableHooks.config(path.join(tmp.path, name))).toEqual([])
    }
    expect(await PluginPortableHooks.config(broken)).toEqual([])
    expect(await PluginPortableHooks.config(path.join(tmp.path, "does-not-exist"))).toEqual([])
  })

  test("portable hooks: resolves dot tokens and keeps option and quoted arguments literal", async () => {
    await using tmp = await tmpdir()
    const pack = path.join(tmp.path, "pack")
    await writeConfig(pack, {
      SessionStart: [
        { hooks: [{ type: "command", command: [".", "./hooks/../hooks/x.mjs", "./hooks/y.mjs", "-x", "--flag=value"] }] },
        { hooks: [{ type: "command", command: `node "a b" 'c d' ${"$"}VAR *` }] },
        { hooks: [{ type: "command", command: "   " }] },
      ],
    })

    const config = await PluginPortableHooks.config(pack)
    expect(config).toEqual([
      {
        event: "SessionStart",
        matcher: undefined,
        command: [pack, path.join(pack, "hooks/x.mjs"), path.join(pack, "hooks/y.mjs"), "-x", "--flag=value"],
        timeout: 60,
      },
      {
        event: "SessionStart",
        matcher: undefined,
        command: ["node", "a b", "c d", "$VAR", "*"],
        timeout: 60,
      },
    ])
  })
})
