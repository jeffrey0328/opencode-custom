import { NodeFileSystem } from "@effect/platform-node"
import { Effect } from "effect"
import { describe, expect, test } from "bun:test"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { isSensitiveKey, redact } from "../src/oplog.js"
import { make } from "../src/oplog/writer.js"

describe("redact", () => {
  test("masks sensitive keys and leaves the rest", () => {
    expect(
      redact({
        apiKey: "sk-secret",
        Authorization: "Basic abc123",
        client_secret: "x",
        token: "t",
        name: "OpenCode",
        nested: { refresh_token: "r", count: 1 },
        list: [{ password: "p" }, { safe: "v" }],
      }),
    ).toEqual({
      apiKey: "***",
      Authorization: "***",
      client_secret: "***",
      token: "***",
      name: "OpenCode",
      nested: { refresh_token: "***", count: 1 },
      list: [{ password: "***" }, { safe: "v" }],
    })
  })

  test("does not redact keys that merely look like sensitive ones", () => {
    expect(redact({ monkey: "m", keyboard: "k", author: "a", publicKey: "pk", monitor: "s" })).toEqual({
      monkey: "m",
      keyboard: "k",
      author: "a",
      publicKey: "pk",
      monitor: "s",
    })
  })

  test("redacts a bare key, a keys array, and apikey exactly", () => {
    expect(redact({ key: "k", keys: ["a"], apikey: "x" })).toEqual({ key: "***", keys: "***", apikey: "***" })
  })
})

describe("isSensitiveKey", () => {
  test("normalizes separators and case", () => {
    expect(isSensitiveKey("apiKey")).toBe(true)
    expect(isSensitiveKey("API_KEY")).toBe(true)
    expect(isSensitiveKey("x-api-key")).toBe(true)
    expect(isSensitiveKey("client.secret")).toBe(true)
    expect(isSensitiveKey("authorization")).toBe(true)
  })

  test("rejects non-sensitive lookalikes", () => {
    expect(isSensitiveKey("author")).toBe(false)
    expect(isSensitiveKey("monkey")).toBe(false)
    expect(isSensitiveKey("keyboard")).toBe(false)
    expect(isSensitiveKey("publicKey")).toBe(false)
  })
})

describe("Oplog writer", () => {
  test("appends redacted JSON lines with a timestamp", async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), "opencode-oplog-"))
    try {
      const effect = Effect.gen(function* () {
        const oplog = yield* make({ directory })
        yield* oplog.append([
          {
            category: "api",
            action: "call",
            data: { method: "POST", path: "/api/session", apiKey: "sk-secret", status: 200 },
          },
          { category: "ui", action: "toggle", data: { target: "spellcheck", value: true } },
        ])
      }).pipe(Effect.provide(NodeFileSystem.layer))

      await Effect.runPromise(effect)

      const text = await fs.readFile(path.join(directory, "oplog.log"), "utf8")
      const lines = text.trim().split("\n").map((line) => JSON.parse(line))
      expect(lines).toHaveLength(2)
      expect(lines[0].category).toBe("api")
      expect(lines[0].data.apiKey).toBe("***")
      expect(lines[0].data.status).toBe(200)
      expect(typeof lines[0].time).toBe("string")
      expect(lines[1].category).toBe("ui")
      expect(lines[1].data.value).toBe(true)
    } finally {
      await fs.rm(directory, { recursive: true, force: true })
    }
  })

  test("rotates the active file and prunes old rotated files", async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), "opencode-oplog-"))
    try {
      // A tiny maxBytes forces a rotation before every append; maxFiles keeps the two newest rotated files.
      const effect = Effect.gen(function* () {
        const oplog = yield* make({ directory, maxBytes: 1, maxFiles: 2 })
        for (let i = 0; i < 6; i++) yield* oplog.append([{ category: "ui", action: "navigate", data: { page: `p${i}` } }])
      }).pipe(Effect.provide(NodeFileSystem.layer))

      await Effect.runPromise(effect)

      const files = (await fs.readdir(directory)).filter((name) => name !== "oplog.log").sort()
      expect(files.length).toBe(2)
      expect(files.every((name) => /^oplog-\d{8}T\d{6}-\d+\.log$/.test(name))).toBe(true)
    } finally {
      await fs.rm(directory, { recursive: true, force: true })
    }
  })
})
