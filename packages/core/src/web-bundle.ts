export * as WebBundle from "./web-bundle.js"

import { Context, Effect, Layer, Option, Schema, Semaphore } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { randomUUID } from "node:crypto"
import path from "node:path"
import { Hash } from "@opencode/util/hash"
import { FSUtil } from "@opencode/util/fs-util"
import { Global } from "@opencode/util/global"
import { makeGlobalNode } from "@opencode/util/effect/app-node"
import { httpClient } from "@opencode/util/effect/app-node-platform"

// The phone web bundle's version manifest, published next to the bundle on the update site. The
// computer compares `version` to what it has cached and only re-downloads when it changes; `sha256`
// rejects a corrupt or half-downloaded bundle before it is ever served.
const Manifest = Schema.Struct({
  version: Schema.String,
  bundle: Schema.String,
  sha256: Schema.String,
}).annotate({ identifier: "WebBundle.Manifest" })
type Manifest = typeof Manifest.Type

// The manifest travels as a JSON string over HTTP and on disk, so it is parsed before decoding.
const decodeManifest = (text: string) => Schema.decodeUnknownOption(Schema.fromJsonString(Manifest))(text)

export interface Options {
  /** Base URL of the update feed; `web/web.json` and `web/<bundle>` are fetched under it. */
  readonly feed?: string
}

export interface Interface {
  /** The cached bundle's path and version, or none when nothing valid is cached yet. */
  readonly current: () => Effect.Effect<Option.Option<{ readonly bundle: string; readonly version: string }>>
  /** Fetches the manifest and replaces the cache when a newer valid bundle is available. */
  readonly refresh: () => Effect.Effect<void>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/WebBundle") {}

// Downloads the relay web bundle into `data/web/`, verified against the manifest's sha256 and published
// atomically, so the phone never receives a corrupt or half-written bundle. With no feed configured (for
// example a non-desktop CLI) `refresh` is a no-op and `current` is none, which the relay's nginx static
// fallback covers. On any failure the previous cache is kept. The caller owns the periodic refresh loop.
export function make(options: Options = {}) {
  return Effect.gen(function* () {
    const fs = yield* FSUtil.Service
    const global = yield* Global.Service
    const http = yield* HttpClient.HttpClient
    const feed = options.feed ?? process.env.OPENCODE_WEB_BUNDLE_FEED
    const root = path.join(global.data, "web")
    const lock = Semaphore.makeUnsafe(1)

    const readCurrent = Effect.fn("WebBundle.readCurrent")(function* () {
      const text = yield* fs.readFileStringSafe(path.join(root, "current.json")).pipe(
        Effect.orElseSucceed(() => undefined),
      )
      return text === undefined ? Option.none() : decodeManifest(text)
    })

    const fetchManifest = Effect.fn("WebBundle.fetchManifest")(function* () {
      if (!feed) return Option.none()
      return yield* HttpClientRequest.get(`${feed}web/web.json`).pipe(
        http.execute,
        Effect.flatMap((response) =>
          response.status === 200 ? Effect.map(response.text, decodeManifest) : Effect.succeed(Option.none()),
        ),
        Effect.orElseSucceed(() => Option.none()),
      )
    })

    const download = Effect.fn("WebBundle.download")(function* (manifest: Manifest) {
      if (!feed) return yield* Effect.fail(new Error("Web bundle feed is not configured"))
      const bytes = yield* HttpClientRequest.get(`${feed}web/${manifest.bundle}`).pipe(
        http.execute,
        Effect.flatMap((response) => HttpClientResponse.filterStatusOk(response)),
        Effect.flatMap((response) => response.arrayBuffer),
      )
      const actual = Hash.sha256(Buffer.from(bytes))
      if (actual !== manifest.sha256)
        return yield* Effect.fail(
          new Error(`Web bundle ${manifest.bundle} SHA-256 mismatch: expected ${manifest.sha256}, got ${actual}`),
        )
      return new Uint8Array(bytes)
    })

    const publish = Effect.fn("WebBundle.publish")(function* (manifest: Manifest, bytes: Uint8Array) {
      yield* fs.ensureDir(root)
      const bundle = path.join(root, manifest.bundle)
      const temporary = path.join(root, `${manifest.bundle}.${process.pid}.${randomUUID()}.tmp`)
      yield* fs.writeFile(temporary, bytes)
      yield* fs.rename(temporary, bundle)
      const marker = path.join(root, "current.json")
      const markerTemp = path.join(root, `current.json.${process.pid}.${randomUUID()}.tmp`)
      yield* fs.writeFileString(markerTemp, JSON.stringify(manifest))
      yield* fs.rename(markerTemp, marker)
    })

    const refresh = Effect.fn("WebBundle.refresh")(function* () {
      yield* lock
        .withPermit(
          Effect.gen(function* () {
            const manifest = yield* fetchManifest()
            if (Option.isNone(manifest)) return
            const current = yield* readCurrent()
            if (
              Option.isSome(current) &&
              current.value.version === manifest.value.version &&
              current.value.sha256 === manifest.value.sha256
            )
              return
            yield* publish(manifest.value, yield* download(manifest.value))
          }),
        )
        .pipe(
          Effect.tapCause((cause) => Effect.logWarning("web bundle refresh failed", { cause })),
          Effect.ignore,
        )
    })

    const current = Effect.fn("WebBundle.current")(function* () {
      const cached = yield* readCurrent()
      if (Option.isNone(cached)) return Option.none()
      const bundle = path.join(root, cached.value.bundle)
      if (!(yield* fs.isFile(bundle))) return Option.none()
      return Option.some({ bundle, version: cached.value.version })
    })

    return Service.of({ current, refresh })
  })
}

export function layer(options?: Options) {
  return Layer.effect(Service, make(options))
}

export const node = makeGlobalNode({ service: Service, layer: layer(), deps: [FSUtil.node, Global.node, httpClient] })
