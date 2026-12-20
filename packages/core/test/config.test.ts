import path from "path"
import fs from "fs/promises"
import { describe, expect, test } from "bun:test"
import { Effect, Layer, Schema } from "effect"
import { parse } from "jsonc-parser"
import { App } from "@opencode/core/app"
import { Bus } from "@opencode/core/bus"
import { Config } from "@opencode/core/config"
import { Watcher } from "@opencode/core/filesystem/watcher"
import { Location } from "@opencode/core/location"
import { AbsolutePath } from "@opencode/core/schema"
import { AppNodeBuilder } from "@opencode/core/effect/app-node-builder"
import { Credential } from "@opencode/core/credential"
import { WellKnown } from "@opencode/core/wellknown"
import { Patch } from "@opencode/schema/config"
import { Global } from "@opencode/util/global"
import { makeGlobalNode } from "@opencode/util/effect/app-node"
import { LayerNode } from "@opencode/util/effect/layer-node"
import { emptyCredentialNode, emptyWellknownNode } from "./fixture/config-nodes"
import { location } from "./fixture/location"
import { withTempDir } from "./fixture/tmpdir"
import { testEffect } from "./lib/effect"

const it = testEffect(Layer.empty)
const decodePatch = Schema.decodeUnknownSync(Patch)

function testLayer(directory: string, global: string, credentials: Credential.Info[] = []) {
  return AppNodeBuilder.build(LayerNode.group([Config.node, Bus.node]), [
    Config.node.replace(Config.configured({ system: false, project: false, claude: false })),
    App.node.replace(App.configured({ channel: "dev" })),
    Location.node.replace(
      Layer.succeed(Location.Service, Location.Service.of(location({ directory: AbsolutePath.make(directory) }))),
    ),
    Global.node.replace(Global.layerWith({ config: global, home: path.join(global, "home") })),
    Credential.node.replace(
      credentials.length
        ? makeGlobalNode({
            service: Credential.Service,
            layer: Layer.mock(Credential.Service, { all: () => Effect.succeed(credentials) }),
            deps: [],
          })
        : emptyCredentialNode,
    ),
    WellKnown.node.replace(emptyWellknownNode),
    Watcher.node.replace(Watcher.testLayer),
  ])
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

  test("leaves provider value validation to the provider schema", () => {
    expect(() => decodePatch({ providers: { foo: { name: 42 } } })).toThrow()
    expect(decodePatch({ providers: { foo: null } }).providers?.foo).toBeNull()
  })
})

describe("credential model configuration", () => {
  it.live("persists scoped model parameters alongside legacy settings across reload", () =>
    withTempDir((tmp) =>
      Effect.gen(function* () {
        const global = path.join(tmp.path, "global")
        const file = path.join(global, "opencode.jsonc")
        const credential = Schema.decodeUnknownSync(Credential.Info)({
          id: "cred-one",
          integrationID: "foo",
          label: "One",
          value: { type: "key", key: "test" },
        })
        yield* Effect.promise(() => fs.mkdir(global, { recursive: true }))
        yield* Effect.promise(() =>
          Bun.write(
            file,
            JSON.stringify({
              experimental: {
                model_parameters: { shared: { context: 1000 } },
                model_list: {
                  foo: { shared: { visible: true, parameters: { context: 2000 } } },
                  bar: { shared: { visible: true, parameters: { context: 3000 } } },
                },
              },
            }),
          ),
        )
        yield* Effect.gen(function* () {
          const config = yield* Config.Service
          yield* config.update!(
            decodePatch({
              experimental: {
                model_credential: "cred-one",
                model_list: { foo: { shared: { visible: true, parameters: { context: 4000, levels: ["high"] } } } },
              },
            }),
          )
          const list = Config.modelList(yield* config.entries())
          expect(list?.foo?.shared?.parameters?.context).toBe(4000)
          expect(list?.foo?.shared?.parameters?.levels).toEqual(["high"])
          expect(list?.bar?.shared?.parameters?.context).toBe(3000)
          expect(json(yield* read(file))).toMatchObject({
            experimental: {
              model_parameters: { shared: { context: 1000 } },
              connection_models: { "cred-one": { foo: { list: { shared: { parameters: { context: 4000 } } } } } },
            },
          })
        }).pipe(Effect.provide(testLayer(tmp.path, global, [credential])))
        yield* Effect.gen(function* () {
          const config = yield* Config.Service
          const list = Config.modelList(yield* config.entries())
          expect(list?.foo?.shared?.parameters?.context).toBe(4000)
          expect(list?.bar?.shared?.parameters?.context).toBe(3000)
        }).pipe(Effect.provide(testLayer(tmp.path, global, [credential])))
      }),
    ),
  )
})
