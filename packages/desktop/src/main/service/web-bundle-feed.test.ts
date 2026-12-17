import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { feedFrom, feedFromManifest, resolve, select } from "./web-bundle-feed"

describe("web bundle feed", () => {
  test("feedFrom keeps https URLs with a trailing slash and rejects everything else", () => {
    expect(feedFrom("https://app.example.com/opencode/")).toBe("https://app.example.com/opencode/")
    expect(feedFrom("https://app.example.com/opencode")).toBe("https://app.example.com/opencode/")
    expect(feedFrom("  https://app.example.com/opencode  ")).toBe("https://app.example.com/opencode/")
    expect(feedFrom("http://app.example.com/opencode/")).toBeUndefined()
    expect(feedFrom("not a url")).toBeUndefined()
    expect(feedFrom("")).toBeUndefined()
    expect(feedFrom(undefined)).toBeUndefined()
  })

  test("feedFromManifest reads the generic provider url electron-builder writes", () => {
    expect(feedFromManifest("provider: generic\nurl: https://app.example.com/opencode/\nupdaterCacheDirName: x")).toBe(
      "https://app.example.com/opencode/",
    )
    expect(feedFromManifest("provider: generic\nurl: https://app.example.com/opencode")).toBe(
      "https://app.example.com/opencode/",
    )
    expect(feedFromManifest("provider: github\nurl: https://github.com/a/b/releases")).toBe(
      "https://github.com/a/b/releases/",
    )
    expect(feedFromManifest("provider: generic")).toBeUndefined()
    expect(feedFromManifest("")).toBeUndefined()
  })

  test("select injects only from the update site sources the updater itself uses", () => {
    // Shipped builds read the packaged manifest.
    expect(
      select({ packaged: true, version: "2.4.6", manifest: "provider: generic\nurl: https://app.example.com/opencode/" }),
    ).toBe("https://app.example.com/opencode/")
    // An unpacked or manifest-less packaged build stays inert.
    expect(select({ packaged: true, version: "2.4.6", feedFile: "https://app.example.com/opencode/" })).toBeUndefined()
    // Only `-local.` stamped dev builds read the machine-local override.
    expect(select({ packaged: false, version: "2.4.6-local.123", feedFile: "https://app.example.com/opencode/" })).toBe(
      "https://app.example.com/opencode/",
    )
    expect(select({ packaged: false, version: "2.4.6", feedFile: "https://app.example.com/opencode/" })).toBeUndefined()
    // A non-https override is not a web bundle feed.
    expect(select({ packaged: false, version: "2.4.6-local.123", feedFile: "http://127.0.0.1:1234/" })).toBeUndefined()
  })

  test("resolve reads the override file of a stamped dev build and stays inert without it", () => {
    const saved = process.env.LOCALAPPDATA
    const root = mkdtempSync(join(tmpdir(), "web-bundle-feed-"))
    const updateDirectory = join(root, "ai.opencode.desktop")
    process.env.LOCALAPPDATA = root

    try {
      // A plain release version never reads the override, even when a file sits there.
      expect(resolve(false, "2.4.6")).toBeUndefined()
      expect(resolve(false, "2.4.6-local.123")).toBeUndefined()

      mkdirSync(updateDirectory)
      writeFileSync(join(updateDirectory, "update-feed-url"), "https://app.example.com/opencode\n")
      expect(resolve(false, "2.4.6-local.123")).toBe("https://app.example.com/opencode/")
    } finally {
      rmSync(root, { recursive: true, force: true })

      if (saved === undefined) delete process.env.LOCALAPPDATA
      else process.env.LOCALAPPDATA = saved
    }
  })
})