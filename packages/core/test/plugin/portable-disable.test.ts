import { describe, expect } from "bun:test"
import path from "node:path"
import { Duration, Effect, Layer, Schedule, Stream } from "effect"
import { define } from "@opencode/plugin/effect/plugin"
import { ensurePluginRuntime } from "@opencode/plugin/runtime"
import { AppNodeBuilder } from "@opencode/core/effect/app-node-builder"
import { LayerNode } from "@opencode/util/effect/layer-node"
import { Global } from "@opencode/util/global"
import { Npm } from "@opencode/util/npm"
import { Bus } from "@opencode/core/bus"
import { ConfigPluginSource } from "@opencode/core/config/plugin/source"
import { Database } from "@opencode/core/database/database"
import { Instance } from "@opencode/core/instance"
import { Location } from "@opencode/core/location"
import { LocationServiceMap } from "@opencode/core/location-services"
import { Mcp } from "@opencode/core/mcp/index"
import { Plugin } from "@opencode/core/plugin"
import { PluginHooks } from "@opencode/core/plugin/hooks"
import { SdkPlugins } from "@opencode/core/plugin/sdk"
import { AbsolutePath } from "@opencode/core/schema"
import { Session } from "@opencode/core/session"
import { Skill } from "@opencode/core/skill"
import { tempGlobalLayer } from "../fixture/global"
import { makeLocationServiceMap } from "../fixture/location-service-map"
import { offlineModels } from "../fixture/models"
import { tmpdirScoped } from "../fixture/tmpdir"
import { testEffect } from "../lib/effect"
import { eventually } from "../lib/eventually"

ensurePluginRuntime()

const writeFiles = (root: string, files: Record<string, string>) =>
  Promise.all(Object.entries(files).map(([file, text]) => Bun.write(path.join(root, file), text)))

// Same controllable config source as supervisor.test.ts: the supervisor re-reads `operations` on each activation.
const source: { activations: number; operations: ConfigPluginSource.Operation[] } = { activations: 0, operations: [] }
const sourceLayer = Layer.succeed(
  ConfigPluginSource.Service,
  ConfigPluginSource.Service.of({
    operations: () =>
      Effect.sync(() => {
        source.activations++
        return source.operations
      }),
    changes: () => Stream.never,
  }),
)

const instances = Layer.effect(
  LocationServiceMap.Service,
  Effect.gen(function* () {
    const map = yield* makeLocationServiceMap(
      (ref: Location.Ref) => Instance.layer(ref, { discovery: false, plugins: [], replacements: bindings }),
      { idleTimeToLive: Duration.infinity },
    )
    const bindings: LayerNode.Replacements = [
      Global.node.replace(tempGlobalLayer),
      offlineModels,
      ConfigPluginSource.node.replace(sourceLayer),
      Npm.node.replace(
        Layer.succeed(
          Npm.Service,
          Npm.Service.of({
            add: (name) => Effect.succeed({ directory: "", name }),
            resolve: (name) => Effect.succeed({ directory: "", name }),
            check: () => Effect.succeed(false),
            update: (name) => Effect.succeed({ directory: "", name }),
            follows: () => Effect.succeed(false),
            reject: () => Effect.succeed(false),
            which: () => Effect.undefined,
          }),
        ),
      ),
      LocationServiceMap.node.replace(Layer.succeed(LocationServiceMap.Service, map)),
      Instance.node.replace(
        Layer.succeed(Instance.Service, {
          provide: (session) => Effect.provide(map.get(session.location)),
        }),
      ),
    ]
    return map
  }),
)

const it = testEffect(
  AppNodeBuilder.build(LayerNode.group([Database.node, Bus.node, SdkPlugins.node, LocationServiceMap.node]), [
    Global.node.replace(tempGlobalLayer),
    offlineModels,
    LocationServiceMap.node.replace(instances),
  ]),
)

type RecordedHook = {
  readonly tag: string
  readonly event: { readonly hook_event_name: string }
}

const PACK = "acme-pack"
const SKILL_ID = Skill.ID.make("pack-skill")
const MCP_NAME = "pack-mcp"

function fixtureFiles(directory: string, pack: string) {
  const exe = process.execPath
  const recorder = [
    'import { appendFileSync } from "node:fs"',
    'let raw = ""',
    "for await (const chunk of process.stdin) raw += chunk",
    "const event = JSON.parse(raw)",
    'appendFileSync("events.jsonl", JSON.stringify({ tag: process.argv[2], event }) + "\\n")',
  ].join("\n")
  const stdio = path.join(import.meta.dir, "../mcp/fixture/stdio.ts")
  return writeFiles(directory, {
    "plugins/acme-code/index.ts": 'export default { id: "acme-code", async setup() {} }',
    [`plugins/${PACK}/.blackbean-plugin/plugin.json`]: JSON.stringify({ name: PACK, version: "1.0.0" }),
    [`plugins/${PACK}/skills/pack-skill/SKILL.md`]:
      "---\nname: pack-skill\ndescription: Skill from the portable pack.\n---\n\nBody of pack-skill.\n",
    [`plugins/${PACK}/stdio.ts`]: `await import(${JSON.stringify(stdio)})`,
    [`plugins/${PACK}/mcp.json`]: JSON.stringify({
      mcpServers: {
        [MCP_NAME]: {
          type: "local",
          command: [process.execPath, "./stdio.ts"],
          environment: { MCP_FIXTURE: JSON.stringify({ era: "modern" }) },
        },
      },
    }),
    [`plugins/${PACK}/hooks/record.mjs`]: recorder,
    [`plugins/${PACK}/hooks/hooks.json`]: JSON.stringify({
      hooks: {
        SessionEnd: [{ hooks: [{ type: "command", command: [exe, "./hooks/record.mjs", "session-end"] }] }],
      },
    }),
  })
}

describe("portable plugin disable", () => {
  it.live(
    "portable plugin: disable stops skills, mcp and hooks",
    () =>
      Effect.gen(function* () {
        const directory = yield* tmpdirScoped()
        const code = path.join(directory.path, "plugins/acme-code")
        const pack = path.join(directory.path, "plugins", PACK)
        yield* Effect.promise(() => fixtureFiles(directory.path, pack))
        const sdk = yield* SdkPlugins.Service
        const locations = yield* LocationServiceMap.Service
        const ref = Location.Ref.make({ directory: AbsolutePath.make(directory.path) })
        source.activations = 0
        source.operations = [
          { type: "add" as const, target: code, options: {} },
          { type: "add" as const, target: pack, options: {} },
        ]
        yield* Effect.gen(function* () {
          const plugins = yield* Plugin.Service
          const skills = yield* Skill.Service
          const mcp = yield* Mcp.Service
          const hooks = yield* PluginHooks.Service
          const local = () =>
            Effect.map(plugins.list(), (inventory) =>
              inventory.filter((plugin) => plugin.source.type === "local").map((plugin) => plugin.id),
            )
          const logPath = path.join(pack, "events.jsonl")
          const readEvents = Effect.promise(async () => {
            const text = await Bun.file(logPath)
              .text()
              .catch(() => "")
            return text
              .split(/\r?\n/)
              .filter((line) => line.length > 0)
              .map((line) => JSON.parse(line) as RecordedHook)
          })
          const idle = { sessionID: Session.ID.make("ses_portable_disable"), background: [] }

          yield* plugins.awaitActivation
          expect(yield* local()).toEqual([Plugin.ID.make("acme-code"), Plugin.ID.make(PACK)])
          expect((yield* skills.list()).some((item) => item.id === SKILL_ID)).toBe(true)
          yield* eventually(mcp.servers(), (servers) =>
            servers.some((server) => server.name === MCP_NAME && server.status.status === "connected"),
          )
          yield* hooks.trigger("session", "experimental.idle", idle)
          yield* eventually(readEvents, (events) => events.some((item) => item.tag === "session-end"))

          source.operations = [
            { type: "add" as const, target: code, options: {} },
            { type: "add" as const, target: pack, options: {} },
            { type: "remove" as const, target: PACK },
          ]
          const disabled = source.activations
          yield* sdk.register(define({ id: "disable-trigger", effect: () => Effect.void }))
          yield* eventually(Effect.sync(() => source.activations), (count) => count > disabled)
          yield* plugins.awaitActivation

          expect(yield* local()).toEqual([Plugin.ID.make("acme-code")])
          expect((yield* skills.list()).some((item) => item.id === SKILL_ID)).toBe(false)
          expect(yield* skills.get(SKILL_ID)).toBeUndefined()
          yield* eventually(mcp.servers(), (servers) => !servers.some((server) => server.name === MCP_NAME))
          const before = (yield* readEvents).length
          yield* hooks.trigger("session", "experimental.idle", idle)
          expect((yield* readEvents).length).toBe(before)
        }).pipe(
          Effect.scoped,
          Effect.provide(locations.get(ref)),
          Effect.ensuring(
            Effect.sync(() => {
              source.operations = []
            }),
          ),
        )
      }),
    30_000,
  )

  it.live(
    "portable plugin: enable restores skills, mcp and hooks",
    () =>
      Effect.gen(function* () {
        const directory = yield* tmpdirScoped()
        const code = path.join(directory.path, "plugins/acme-code")
        const pack = path.join(directory.path, "plugins", PACK)
        yield* Effect.promise(() => fixtureFiles(directory.path, pack))
        const sdk = yield* SdkPlugins.Service
        const locations = yield* LocationServiceMap.Service
        const ref = Location.Ref.make({ directory: AbsolutePath.make(directory.path) })
        source.activations = 0
        source.operations = [
          { type: "add" as const, target: code, options: {} },
          { type: "add" as const, target: pack, options: {} },
          { type: "remove" as const, target: PACK },
        ]
        yield* Effect.gen(function* () {
          const plugins = yield* Plugin.Service
          const skills = yield* Skill.Service
          const mcp = yield* Mcp.Service
          const hooks = yield* PluginHooks.Service
          const local = () =>
            Effect.map(plugins.list(), (inventory) =>
              inventory.filter((plugin) => plugin.source.type === "local").map((plugin) => plugin.id),
            )
          const logPath = path.join(pack, "events.jsonl")
          const readEvents = Effect.promise(async () => {
            const text = await Bun.file(logPath)
              .text()
              .catch(() => "")
            return text
              .split(/\r?\n/)
              .filter((line) => line.length > 0)
              .map((line) => JSON.parse(line) as RecordedHook)
          })
          const idle = { sessionID: Session.ID.make("ses_portable_enable"), background: [] }

          yield* plugins.awaitActivation
          expect(yield* local()).toEqual([Plugin.ID.make("acme-code")])
          expect((yield* skills.list()).some((item) => item.id === SKILL_ID)).toBe(false)
          expect((yield* mcp.servers()).some((server) => server.name === MCP_NAME)).toBe(false)
          yield* hooks.trigger("session", "experimental.idle", idle)
          expect((yield* readEvents).length).toBe(0)

          source.operations = [
            { type: "add" as const, target: code, options: {} },
            { type: "add" as const, target: pack, options: {} },
          ]
          const enabled = source.activations
          yield* sdk.register(define({ id: "enable-trigger", effect: () => Effect.void }))
          yield* eventually(Effect.sync(() => source.activations), (count) => count > enabled)
          yield* plugins.awaitActivation

          expect(yield* local()).toEqual([Plugin.ID.make("acme-code"), Plugin.ID.make(PACK)])
          expect((yield* skills.list()).some((item) => item.id === SKILL_ID)).toBe(true)
          yield* eventually(mcp.servers(), (servers) =>
            servers.some((server) => server.name === MCP_NAME && server.status.status === "connected"),
          )
          const before = (yield* readEvents).length
          yield* hooks.trigger("session", "experimental.idle", idle)
          const events = yield* readEvents.pipe(
            Effect.repeat({
              until: (items) => items.length > before,
              schedule: Schedule.spaced("25 millis"),
            }),
            Effect.timeout("10 seconds"),
          )
          expect(events.length).toBeGreaterThan(before)
        }).pipe(
          Effect.scoped,
          Effect.provide(locations.get(ref)),
          Effect.ensuring(
            Effect.sync(() => {
              source.operations = []
            }),
          ),
        )
      }),
    30_000,
  )
})
