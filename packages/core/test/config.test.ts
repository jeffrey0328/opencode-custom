import path from "path"
import fs from "fs/promises"
import { describe, expect, test } from "bun:test"
import { Effect, Layer, Schema } from "effect"
import { parse } from "jsonc-parser"
import { App } from "@opencode/core/app"
import { Bus } from "@opencode/core/bus"
import { Config } from "@opencode/core/config"
import { Flag } from "@opencode/core/flag"
import { Watcher } from "@opencode/core/filesystem/watcher"
import { Location } from "@opencode/core/location"
import { AbsolutePath } from "@opencode/core/schema"
import { AppNodeBuilder } from "@opencode/core/effect/app-node-builder"
import { Credential } from "@opencode/core/credential"
import { WellKnown } from "@opencode/core/wellknown"
import { Patch } from "@opencode/schema/config"
import { Global } from "@opencode/util/global"
import { LayerNode } from "@opencode/util/effect/layer-node"
import { emptyCredentialNode, emptyWellknownNode } from "./fixture/config-nodes"
import { location } from "./fixture/location"
import { withTempDir } from "./fixture/tmpdir"
import { testEffect } from "./lib/effect"

const it = testEffect(Layer.empty)
const decodePatch = Schema.decodeUnknownSync(Patch)

// `overrides` is the `OPENCODE_FLAGS` value: the reference caches the environment's value once per process, so tests
// hand it in instead of mutating the environment.
function testLayer(directory: string, global: string, overrides?: string) {
  return AppNodeBuilder.build(LayerNode.group([Config.node, Bus.node]), [
    Config.node.replace(Config.configured({ system: false, project: false, claude: false })),
    App.node.replace(App.configured({ channel: "dev" })),
    Location.node.replace(
      Layer.succeed(
        Location.Service,
        Location.Service.of(location({ directory: AbsolutePath.make(directory) })),
      ),
    ),
    Global.node.replace(Global.layerWith({ config: global, home: path.join(global, "home") })),
    Credential.node.replace(emptyCredentialNode),
    WellKnown.node.replace(emptyWellknownNode),
    Watcher.node.replace(Watcher.testLayer),
  ]).pipe(Layer.provide(Layer.succeed(Flag.Overrides, overrides)))
}

const read = (file: string) => Effect.promise(() => Bun.file(file).text())
const json = (text: string): unknown => parse(text, [], { allowTrailingComma: true })

describe("Config.update providers", () => {
  it.live("writes a custom provider into the global jsonc file, then removes it and the empty key", () =>
    withTempDir((tmp) =>
      Effect.gen(function* () {
        const global = path.join(tmp.path, "global")
        const file = path.join(global, "opencode.jsonc")
        yield* Effect.promise(() => fs.mkdir(global, { recursive: true }))
        yield* Effect.promise(() => Bun.write(file, '{\n  // keep this comment\n  "shell": "bash"\n}\n'))
        yield* Effect.gen(function* () {
          const config = yield* Config.Service
          yield* config.update!(
            decodePatch({ providers: { foo: { name: "Foo", settings: { baseURL: "https://example.com" } } } }),
          )
          const written = yield* read(file)
          expect(written).toContain("// keep this comment")
          expect(json(written)).toEqual({
            shell: "bash",
            providers: { foo: { name: "Foo", settings: { baseURL: "https://example.com" } } },
          })
          expect(Config.latest(yield* config.entries(), "providers")?.foo?.name).toBe("Foo")

          yield* config.update!(decodePatch({ providers: { foo: null } }))
          const removed = yield* read(file)
          expect(removed).toContain("// keep this comment")
          expect(json(removed)).toEqual({ shell: "bash" })
          expect(Config.latest(yield* config.entries(), "providers")).toBeUndefined()
        }).pipe(Effect.provide(testLayer(tmp.path, global)))
      }),
    ),
  )

  it.live("adds unknown provider ids and leaves the legacy provider key to the reader", () =>
    withTempDir((tmp) =>
      Effect.gen(function* () {
        const global = path.join(tmp.path, "global")
        const file = path.join(global, "opencode.jsonc")
        yield* Effect.promise(() => fs.mkdir(global, { recursive: true }))
        yield* Effect.promise(() =>
          Bun.write(file, JSON.stringify({ provider: { foo: { name: "Legacy Foo" } } }, null, 2)),
        )
        yield* Effect.gen(function* () {
          const config = yield* Config.Service
          yield* config.update!(
            decodePatch({
              providers: { "custom-one": { name: "One" }, "custom.two": { name: "Two" }, foo: { name: "New Foo" } },
            }),
          )
          const written = yield* read(file)
          expect(json(written)).toEqual({
            provider: { foo: { name: "Legacy Foo" } },
            providers: { "custom-one": { name: "One" }, "custom.two": { name: "Two" }, foo: { name: "New Foo" } },
          })
          const providers = Config.latest(yield* config.entries(), "providers")
          expect(Object.keys(providers ?? {}).toSorted()).toEqual(["custom-one", "custom.two", "foo"])
          expect(providers?.foo?.name).toBe("New Foo")
        }).pipe(Effect.provide(testLayer(tmp.path, global)))
      }),
    ),
  )

  it.live("ignores providers while the custom_providers flag is off and still applies shell", () =>
    withTempDir((tmp) =>
      Effect.gen(function* () {
        const global = path.join(tmp.path, "global")
        const file = path.join(global, "opencode.jsonc")
        yield* Effect.promise(() => fs.mkdir(global, { recursive: true }))
        yield* Effect.gen(function* () {
          const config = yield* Config.Service
          yield* config.update!(decodePatch({ shell: "pwsh", providers: { foo: { name: "Foo" } } }))
          expect(json(yield* read(file))).toEqual({ shell: "pwsh" })
          expect(Config.latest(yield* config.entries(), "providers")).toBeUndefined()
        }).pipe(Effect.provide(testLayer(tmp.path, global, "-custom_providers")))
      }),
    ),
  )

  test("leaves provider value validation to the provider schema", () => {
    expect(() => decodePatch({ providers: { foo: { name: 42 } } })).toThrow()
    expect(decodePatch({ providers: { foo: null } }).providers?.foo).toBeNull()
  })
})
