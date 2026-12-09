import { expect, test } from "bun:test"
import { mkdtemp, rename, rm, writeFile } from "node:fs/promises"
import { get } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { parseRemoteFeed, serveLocalUpdates } from "./local-feed"

test("a remote feed only accepts https URLs and keeps the app path", () => {
  const cases = [
    ["https://app.example.com/opencode/", "https://app.example.com/opencode/"],
    ["https://app.example.com/opencode", "https://app.example.com/opencode/"],
    ["  https://app.example.com/opencode/ \n", "https://app.example.com/opencode/"],
    ["http://app.example.com/opencode/", undefined],
    ["file:///C:/updates/", undefined],
    ["not a url", undefined],
    ["", undefined],
  ] as const

  for (const [input, expected] of cases) expect(parseRemoteFeed(input)).toBe(expected)
})

test("the local update feed serves published packages, then closes with its owner", async () => {
  const directory = await mkdtemp(join(tmpdir(), "opencode-local-update-"))
  const controller = new AbortController()

  try {
    const url = await serveLocalUpdates(directory, controller.signal)
    const manifest = new URL("latest.yml", url)
    const installer = "opencode-local-2.4.5-local.1.exe"

    expect((await read(manifest)).status).toBe(404)
    await writeFile(join(directory, installer), "installer")
    await writeFile(join(directory, ".next"), `path: ${installer}\n`)
    await rename(join(directory, ".next"), join(directory, "latest.yml"))

    expect(new URL(url).hostname).toBe("127.0.0.1")
    expect((await read(`${manifest}?noCache=1`)).body).toBe(`path: ${installer}\n`)
    expect((await read(new URL(installer, url))).body).toBe("installer")
    expect((await read(new URL("/latest.yml", url))).status).toBe(404)
    expect((await read(new URL("other.exe", url))).status).toBe(404)

    controller.abort()
    await expect(read(manifest)).rejects.toThrow()
  } finally {
    controller.abort()
    await rm(directory, { recursive: true, force: true })
  }
})

function read(url: URL | string) {
  return new Promise<{ status: number | undefined; body: string }>((resolve, reject) => {
    get(url, async (response) => {
      response.setEncoding("utf8")
      let body = ""

      for await (const chunk of response) body += chunk
      resolve({ status: response.statusCode, body })
    }).on("error", reject)
  })
}
