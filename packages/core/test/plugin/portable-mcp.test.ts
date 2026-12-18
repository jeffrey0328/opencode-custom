import { describe, expect, test } from "bun:test"
import path from "node:path"
import { PluginPortableMcp } from "@opencode/core/plugin/portable-mcp"
import { tmpdir } from "../fixture/tmpdir"

const writeFiles = (root: string, files: Record<string, string>) =>
  Promise.all(Object.entries(files).map(([file, text]) => Bun.write(path.join(root, file), text)))

const local = { type: "local", command: ["node", "./server.js"] }
const remote = { type: "remote", url: "https://example.com/mcp" }

describe("PluginPortableMcp.servers", () => {
  test("portable mcp: merges both files and gives mcp.json priority", async () => {
    await using tmp = await tmpdir()
    const pack = path.join(tmp.path, "pack")
    await writeFiles(tmp.path, {
      "pack/mcp.json": JSON.stringify({ mcpServers: { shared: remote, primary: local } }),
      "pack/.mcp.json": JSON.stringify({
        mcpServers: { shared: { type: "remote", url: "https://other.example.com/mcp" }, secondary: remote },
      }),
    })

    const servers = await PluginPortableMcp.servers(pack)
    expect(servers).toEqual({
      shared: { type: "remote", url: "https://example.com/mcp" },
      primary: { type: "local", command: ["node", path.join(pack, "server.js")] },
      secondary: { type: "remote", url: "https://example.com/mcp" },
    })
  })

  test("portable mcp: keeps a same-named entry from mcp.json even when it is unqualified", async () => {
    await using tmp = await tmpdir()
    const pack = path.join(tmp.path, "pack")
    await writeFiles(tmp.path, {
      "pack/mcp.json": JSON.stringify({ mcpServers: { shared: { type: "remote" } } }),
      "pack/.mcp.json": JSON.stringify({ mcpServers: { shared: remote } }),
    })

    expect(await PluginPortableMcp.servers(pack)).toEqual({})
  })

  test("portable mcp: accepts qualified local and remote entries and keeps optional fields", async () => {
    await using tmp = await tmpdir()
    const pack = path.join(tmp.path, "pack")
    await writeFiles(tmp.path, {
      "pack/mcp.json": JSON.stringify({
        mcpServers: {
          local: {
            type: "local",
            command: ["node", "-y", "tool"],
            cwd: "sub",
            environment: { TOKEN: "x" },
            timeout: { startup: 1000 },
            codemode: false,
            disabled: false,
            protocol: "legacy",
          },
          remote: {
            type: "remote",
            url: "http://127.0.0.1:9/mcp",
            headers: { authorization: "Bearer x" },
            pool: true,
          },
        },
      }),
    })

    expect(await PluginPortableMcp.servers(pack)).toEqual({
      local: {
        type: "local",
        command: ["node", "-y", "tool"],
        cwd: path.join(pack, "sub"),
        environment: { TOKEN: "x" },
        timeout: { startup: 1000 },
        codemode: false,
        disabled: false,
        protocol: "legacy",
      },
      remote: {
        type: "remote",
        url: "http://127.0.0.1:9/mcp",
        headers: { authorization: "Bearer x" },
        pool: true,
      },
    })
  })

  test("portable mcp: skips entries without a known type or with wrong field types", async () => {
    await using tmp = await tmpdir()
    const pack = path.join(tmp.path, "pack")
    await writeFiles(tmp.path, {
      "pack/mcp.json": JSON.stringify({
        mcpServers: {
          "no-type": { command: ["node"] },
          "unknown-type": { type: "stdio", command: ["node"] },
          "command-string": { type: "local", command: "node" },
          "empty-command": { type: "local", command: [] },
          "blank-item": { type: "local", command: ["node", ""] },
          "bad-environment": { type: "local", command: ["node"], environment: { A: 1 } },
          "bad-url": { type: "remote", url: "" },
          "not-http": { type: "remote", url: "ftp://example.com/mcp" },
          "not-url": { type: "remote", url: "not a url" },
          "bad-headers": { type: "remote", url: "https://example.com/mcp", headers: [] },
          "": local,
          ok: local,
        },
      }),
    })

    expect(Object.keys(await PluginPortableMcp.servers(pack))).toEqual(["ok"])
  })

  test("portable mcp: skips entries whose paths escape the package", async () => {
    await using tmp = await tmpdir()
    const pack = path.join(tmp.path, "pack")
    await writeFiles(tmp.path, {
      "pack/mcp.json": JSON.stringify({
        mcpServers: {
          "cwd-escape": { type: "local", command: ["node"], cwd: "../outside" },
          "cwd-absolute-outside": { type: "local", command: ["node"], cwd: path.join(tmp.path, "elsewhere") },
          "command-escape": { type: "local", command: ["node", "./../../outside.js"] },
          "command-parent": { type: "local", command: ["node", "../outside.js"] },
          "command-kept": { type: "local", command: ["npx", "-y", "some-package", path.join(tmp.path, "abs.js")] },
          ok: { type: "local", command: ["node", "./server.js"], cwd: "." },
        },
      }),
    })

    const servers = await PluginPortableMcp.servers(pack)
    expect(Object.keys(servers)).toEqual(["command-kept", "ok"])
    expect(servers["command-kept"]).toEqual({
      type: "local",
      command: ["npx", "-y", "some-package", path.join(tmp.path, "abs.js")],
    })
    expect(servers.ok).toEqual({ type: "local", command: ["node", path.join(pack, "server.js")], cwd: pack })
  })

  test("portable mcp: reads nothing from broken or missing files", async () => {
    await using tmp = await tmpdir()
    await writeFiles(tmp.path, {
      "broken/mcp.json": "{ not json",
      "array/mcp.json": "[]",
      "no-object/mcp.json": JSON.stringify({ mcpServers: [local] }),
      "only-dot/.mcp.json": JSON.stringify({ mcpServers: { ok: local } }),
    })

    expect(await PluginPortableMcp.servers(path.join(tmp.path, "broken"))).toEqual({})
    expect(await PluginPortableMcp.servers(path.join(tmp.path, "array"))).toEqual({})
    expect(await PluginPortableMcp.servers(path.join(tmp.path, "no-object"))).toEqual({})
    expect(await PluginPortableMcp.servers(path.join(tmp.path, "missing"))).toEqual({})
    expect(Object.keys(await PluginPortableMcp.servers(path.join(tmp.path, "only-dot")))).toEqual(["ok"])
  })
})
