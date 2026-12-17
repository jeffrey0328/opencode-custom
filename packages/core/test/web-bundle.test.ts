import { createHash } from "node:crypto"
import { expect, test } from "bun:test"
import { Effect, Option } from "effect"
import { FetchHttpClient } from "effect/http"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { WebBundle } from "@opencode/core/web-bundle"
import { Global } from "@opencode/util/global"
import { FSUtil } from "@opencode/util/fs-util"
import { httpClient } from "@opencode/util/effect/app-node-platform"
import { LayerNode } from "@opencode/util/effect/layer-node"

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex")

const layer = (dir: string) =>
  LayerNode.compile(LayerNode.group([FSUtil.node, Global.node, httpClient]), {
    replacements: [Global.node.replace(Global.layerWith({ data: dir }))],
  })

const run = <A>(dir: string, feed: string, body: (service: WebBundle.Interface) => Effect.Effect<A, never, never>) =>
  Effect.gen(function* () {
    const service = yield* WebBundle.make({ feed })
    return yield* body(service)
  }).pipe(
    Effect.provide(layer(dir)),
    Effect.provideService(FetchHttpClient.Fetch, fetch),
    Effect.orDie,
    Effect.runPromise,
  )

// A local update site serving the version manifest and one bundle; `downloads` counts bundle fetches
// so a skipped re-download is observable, and the bundle can be corrupted or taken offline mid-test.
function serveWeb() {
  const state = {
    manifest: { version: "2.7.1", bundle: "web-2.7.1.bin", sha256: "" },
    bundle: new Uint8Array([1, 2, 3, 4, 5]),
    downloads: 0,
  }
  state.manifest.sha256 = sha256(state.bundle)
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const url = new URL(request.url)
      if (url.pathname === "/web/web.json") return Response.json(state.manifest)
      if (url.pathname.startsWith("/web/")) {
        state.downloads++
        return new Response(state.bundle)
      }
      return new Response(null, { status: 404 })
    },
  })
  return { state, url: server.url.href, server }
}

test("downloads, verifies, and caches the newest web bundle", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "web-bundle-"))
  const site = serveWeb()
  try {
    const current = await run(dir, site.url, (service) =>
      Effect.gen(function* () {
        yield* service.refresh()
        return yield* service.current()
      }),
    )
    expect(Option.isSome(current)).toBe(true)
    if (Option.isSome(current)) {
      expect(current.value.version).toBe("2.7.1")
      expect(current.value.bundle).toBe(path.join(dir, "web", "web-2.7.1.bin"))
    }
  } finally {
    await site.server.stop(true)
    await rm(dir, { recursive: true, force: true })
  }
})

test("rejects a corrupt or truncated bundle so it is never served", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "web-bundle-"))
  const site = serveWeb()
  // The manifest promises the real hash, but the site serves half the bytes.
  site.state.bundle = site.state.bundle.slice(0, 2)
  try {
    const current = await run(dir, site.url, (service) =>
      Effect.gen(function* () {
        yield* service.refresh()
        return yield* service.current()
      }),
    )
    expect(Option.isNone(current)).toBe(true)
  } finally {
    await site.server.stop(true)
    await rm(dir, { recursive: true, force: true })
  }
})

test("keeps the previous cache when the site goes offline", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "web-bundle-"))
  const site = serveWeb()
  try {
    const first = await run(dir, site.url, (service) =>
      Effect.gen(function* () {
        yield* service.refresh()
        return yield* service.current()
      }),
    )
    expect(Option.isSome(first)).toBe(true)
    await site.server.stop(true)
    const second = await run(dir, site.url, (service) =>
      Effect.gen(function* () {
        yield* service.refresh()
        return yield* service.current()
      }),
    )
    expect(Option.isSome(second)).toBe(true)
    if (Option.isSome(second)) expect(second.value.version).toBe("2.7.1")
  } finally {
    await site.server.stop(true)
    await rm(dir, { recursive: true, force: true })
  }
})

test("skips the download when the cached version matches the manifest", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "web-bundle-"))
  const site = serveWeb()
  try {
    const first = await run(dir, site.url, (service) =>
      Effect.gen(function* () {
        yield* service.refresh()
        return yield* service.current()
      }),
    )
    expect(Option.isSome(first)).toBe(true)
    expect(site.state.downloads).toBe(1)
    await run(dir, site.url, (service) =>
      Effect.gen(function* () {
        yield* service.refresh()
      }),
    )
    expect(site.state.downloads).toBe(1)
    // A new version is pulled and replaces the cache.
    site.state.manifest = { version: "2.7.2", bundle: "web-2.7.2.bin", sha256: sha256(site.state.bundle) }
    const current = await run(dir, site.url, (service) =>
      Effect.gen(function* () {
        yield* service.refresh()
        return yield* service.current()
      }),
    )
    expect(site.state.downloads).toBe(2)
    expect(Option.isSome(current)).toBe(true)
    if (Option.isSome(current)) expect(current.value.version).toBe("2.7.2")
  } finally {
    await site.server.stop(true)
    await rm(dir, { recursive: true, force: true })
  }
})
