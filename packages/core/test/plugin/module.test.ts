import { expect } from "bun:test"
import { cp, mkdir } from "node:fs/promises"
import path from "node:path"
import {
  Brand,
  Cause,
  Context,
  Deferred,
  Effect,
  Exit,
  Fiber,
  Layer,
  Option,
  Schedule,
  Schema,
  Scope,
  Stream,
} from "effect"
import { Agent } from "@opencode/schema/agent"
import { SessionMessage } from "@opencode/schema/session-message"
import { AppNodeBuilder } from "@opencode/core/effect/app-node-builder"
import { Watcher } from "@opencode/core/filesystem/watcher"
import { Location } from "@opencode/core/location"
import { LocationServiceMap } from "@opencode/core/location-services"
import { Plugin } from "@opencode/core/plugin"
import { Mcp } from "@opencode/core/mcp/index"
import { PluginHooks } from "@opencode/core/plugin/hooks"
import { PluginModule } from "@opencode/core/plugin/module"
import { Rpc } from "@opencode/core/rpc"
import { AbsolutePath } from "@opencode/core/schema"
import { Session } from "@opencode/core/session"
import { Skill } from "@opencode/core/skill"
import { Tool } from "@opencode/core/tool"
import { execute } from "@opencode/core/tool/runtime"
import { Global } from "@opencode/util/global"
import { Npm } from "@opencode/util/npm"
import { createForeignPackageFilter, ensurePluginRuntime } from "@opencode/plugin/runtime"
import { createLoader, discoverPluginRuntimeSpecifiers, pluginRuntimeLoaderCode } from "@opencode/plugin/runtime-modules"
import { tempGlobalLayer } from "../fixture/global"
import { setOrganizationPolicy } from "../fixture/policy"
import { tmpdirScoped } from "../fixture/tmpdir"
import { testEffect } from "../lib/effect"
import { noToolCalls } from "../lib/tool"
import { eventually } from "../lib/eventually"
import { serve } from "../mcp/fixture/http"
import { makePluginTestLayer, PluginTestLayer } from "./fixture"

ensurePluginRuntime()

const it = testEffect(
  Layer.mergeAll(
    PluginTestLayer,
    AppNodeBuilder.build(Npm.node, [Global.node.replace(tempGlobalLayer)]),
    Watcher.layer().pipe(Layer.provide(Watcher.nativeLayer)),
  ),
)

const itMcp = testEffect(
  Layer.mergeAll(
    makePluginTestLayer(undefined, undefined, [Mcp.node.replace(Mcp.node)]),
    AppNodeBuilder.build(Npm.node, [Global.node.replace(tempGlobalLayer)]),
    Watcher.layer().pipe(Layer.provide(Watcher.nativeLayer)),
  ),
)

it.live("watches creation of an external helper with missing parent directories", () =>
  Effect.gen(function* () {
    const directory = yield* tmpdirScoped()
    const entry = path.join(directory.path, "plugin/index.ts")
    yield* Effect.promise(() => Bun.write(entry, 'export { default } from "../shared/new/nested/helper.ts"'))
    const modules = yield* PluginModule.make()
    const operation = { type: "add" as const, target: path.dirname(entry), options: {} }
    expect(Exit.isFailure(yield* modules.load(operation).pipe(Effect.exit))).toBe(true)
    // Parcel's Windows backend starts reading changes on its own thread after subscribe resolves, so a file created
    // right away can go unseen. Create probe directories, one event each, until the watch reports one.
    const armed = yield* modules.changes().pipe(Stream.runHead, Effect.forkScoped({ startImmediately: true }))
    let probes = 0
    yield* Effect.promise(() => mkdir(path.join(directory.path, `probe-${probes++}`))).pipe(
      Effect.andThen(Fiber.join(armed).pipe(Effect.timeout("500 millis"))),
      Effect.retry(Schedule.forever),
      Effect.timeout("10 seconds"),
    )
    const changed = yield* modules
      .changes()
      .pipe(Stream.runHead, Effect.timeout("5 seconds"), Effect.forkScoped({ startImmediately: true }))
    yield* Effect.promise(() =>
      Bun.write(
        path.join(directory.path, "shared/new/nested/helper.ts"),
        'export default { id: "appeared", async setup() {} }',
      ),
    )
    yield* Fiber.join(changed)
    const loaded = yield* modules.load(operation)
    expect(loaded).toMatchObject({ id: "appeared" })
  }),
)

it.live("interrupts pending watcher setup when the loader scope closes during module evaluation", () =>
  Effect.gen(function* () {
    const directory = yield* tmpdirScoped()
    const entry = path.join(directory.path, "index.ts")
    const entered = path.join(directory.path, "entered")
    const release = path.join(directory.path, "release")
    const started = yield* Deferred.make<void>()
    const stopped = yield* Deferred.make<void>()
    const gate = yield* Deferred.make<void>()
    const scope = yield* Scope.make()
    yield* Effect.addFinalizer(() =>
      Effect.promise(() => Bun.write(release, "release")).pipe(
        Effect.andThen(Deferred.succeed(gate, undefined)),
        Effect.andThen(Scope.close(scope, Exit.void)),
      ),
    )
    yield* Effect.promise(() =>
      Bun.write(
        entry,
        `
        await Bun.write(${JSON.stringify(entered)}, "entered")
        while (!(await Bun.file(${JSON.stringify(release)}).exists())) await Bun.sleep(5)
        export default { id: "pending", async setup() {} }
      `,
      ),
    )
    const modules = yield* PluginModule.make().pipe(
      Effect.provideService(Scope.Scope, scope),
      Effect.provideService(Watcher.Service, {
        subscribe: () =>
          Deferred.succeed(started, undefined).pipe(
            Effect.andThen(Deferred.await(gate)),
            Effect.ensuring(Deferred.succeed(stopped, undefined)),
            Effect.as(Stream.never),
          ),
      }),
    )
    yield* modules.load({ type: "add", target: directory.path, options: {} }).pipe(Effect.forkIn(scope))
    yield* Deferred.await(started)
    yield* Effect.promise(() => Bun.file(entered).exists()).pipe(
      Effect.repeat({ until: (exists) => exists, schedule: Schedule.spaced("5 millis") }),
      Effect.timeout("2 seconds"),
    )
    yield* Scope.close(scope, Exit.void)
    expect(yield* Deferred.isDone(stopped)).toBe(true)
    yield* Effect.promise(() => Bun.write(release, "release"))
    // Let the uncancellable native import finish; Bun's test runner detects unhandled rejections.
    yield* Effect.promise(() => Bun.sleep(50))
  }),
)

it.live("loads plugins and their transitive dependencies against the host's Effect and @opencode/plugin instances", () =>
  Effect.gen(function* () {
    const directory = yield* tmpdirScoped()
    const pluginDir = path.join(directory.path, "plugin")
    const pluginEffectDir = path.join(pluginDir, "node_modules/effect")
    const hostEffectDir = path.dirname(Bun.resolveSync("effect/package.json", import.meta.dir))

    yield* Effect.promise(async () => {
      await cp(path.join(hostEffectDir, "dist"), path.join(pluginEffectDir, "dist"), {
        recursive: true,
        filter: (src) => !src.endsWith(".d.ts") && !src.endsWith(".map") && !/httpApi(?:Scalar|Swagger)\.js$/.test(src),
      })
      const pkg = { ...(await Bun.file(path.join(hostEffectDir, "package.json")).json()), version: "4.0.0-rc.111" }

      // Sabotage the plugin's own Effect copy with the version-skew failure modes so loading it would crash:
      // 1. Effect.log reading an incompatible fiber log-level property (crashing host logger with logLevel.toUpperCase)
      // 2. Effect.runPromise calling fiber.succeedWith on a host fiber
      // 3. Schema.withDecodingDefault / Schema.Int / Schema.isPattern / Schema.Trim using foreign parser sentinels
      const internalEffectPath = path.join(pluginEffectDir, "dist/internal/effect.js")
      const originalInternalEffect = await Bun.file(internalEffectPath).text()
      const logPattern =
        /const logLevel = level \?\? fiber\.(?:currentLogLevel|cache\.logLevel);\r?\n\s*if \(isLogLevelGreaterThan\(fiber\.(?:minimumLogLevel|cache\.minimumLogLevel), logLevel\)\) \{/
      const runPromisePattern = /const runPromiseExit = runPromiseExitWith\(context\);/
      expect(logPattern.test(originalInternalEffect)).toBe(true)
      expect(runPromisePattern.test(originalInternalEffect)).toBe(true)

      await writeFiles(pluginDir, {
        "node_modules/effect/package.json": JSON.stringify(pkg),
        "node_modules/effect/dist/internal/effect.js": originalInternalEffect
          .replace(
            logPattern,
            "const logLevel = level ?? fiber.foreignSkew?.logLevel;\n    if (isLogLevelGreaterThan(fiber.foreignSkew?.minimumLogLevel, logLevel)) {",
          )
          .replace(
            runPromisePattern,
            "if (true) return (effect) => Promise.resolve().then(() => { const fiber = {}; return fiber.succeedWith(effect); });\n  const runPromiseExit = runPromiseExitWith(context);",
          ),
        "node_modules/transitive-dep/package.json":
          '{"name":"transitive-dep","type":"module","exports":{".":"./index.js"}}',
        "node_modules/transitive-dep/index.js": `import { Effect, Schema } from "effect"
import { some } from "effect/Option"
export const depToolInput = Schema.Struct({
  mode: Schema.String.pipe(Schema.withDecodingDefault(Effect.succeed("from-dep"))),
  count: Schema.Int,
  code: Schema.Trim.check(Schema.isPattern(/^v[0-9]+$/)),
})
export const depCaptured = { Effect, Schema, some }`,
        "node_modules/@opencode/plugin/package.json":
          '{"name":"@opencode/plugin","type":"module","exports":{"./effect":"./effect.js","./rpc":"./rpc.js"}}',
        "node_modules/@opencode/plugin/effect.js": "export const Plugin = { define: (p) => p }",
        "node_modules/@opencode/plugin/rpc.js": "export const Rpc = { define: (d) => d }",
        "index.ts": `import { Plugin } from "@opencode/plugin/effect"
import { Rpc } from "@opencode/plugin/rpc"
import { Effect, Schema } from "effect"
import { some } from "effect/Option"
import { nominal } from "effect/Brand"
import { depCaptured, depToolInput } from "transitive-dep"

export const captured = {
  plugin: { Effect, Schema, some, nominal },
  dep: depCaptured,
  pluginCount: -1,
}

const Contract = Rpc.define({
  id: "host-effect-rpc",
  methods: {
    check: {
      input: Schema.Struct({
        count: Schema.Int.pipe(Schema.withDecodingDefault(Effect.succeed(5))),
        tag: Schema.Trim.check(Schema.isPattern(/^v[0-9]+$/)),
      }),
      output: Schema.Struct({ value: Schema.String }),
    },
  },
  events: {},
})

export default Plugin.define({
  id: "host-effect-fixture",
  effect: (ctx) =>
    Effect.gen(function* () {
      yield* Effect.log("setup log from plugin")
      const listed = yield* Effect.promise(() =>
        Effect.runPromise(ctx.plugin.list().pipe(Effect.orDie)),
      )
      captured.pluginCount = listed.data.length

      yield* ctx.tool.transform((editor) => {
        editor.add({
          name: "check_tool",
          description: "Tool with decoding default from transitive dependency and Int/Trim/isPattern checks",
          input: depToolInput,
          output: Schema.Struct({ formatted: Schema.String }),
          execute: ({ mode, count, code }) =>
            Effect.log("executing check_tool").pipe(
              Effect.as({
                output: { formatted: \`\${mode}:\${code}:\${count}\` },
                content: \`\${mode}:\${code}:\${count}\`,
              }),
            ),
        })
      })

      yield* ctx.rpc.register(Contract, {
        check: ({ count, tag }) =>
          Effect.log("executing rpc check").pipe(
            Effect.as({ value: \`\${tag}#\${count}\` }),
          ),
      }).pipe(Effect.orDie)
    }),
})`,
      })
    })

    const modules = yield* PluginModule.make()
    const plugins = yield* Plugin.Service
    const tools = yield* Tool.Service
    const rpc = yield* Rpc.Service

    const definition = yield* modules.load({ type: "add", target: pluginDir, options: {} })
    if ("pending" in definition || "blocked" in definition) return yield* Effect.die(new Error("Local plugin was not loaded"))
    yield* plugins.activate([definition])
    yield* plugins.awaitActivation

    expect(yield* plugins.list()).toMatchObject([{ id: "host-effect-fixture", state: { status: "active" } }])

    const imported = yield* Effect.promise(() => import(path.join(pluginDir, "index.ts")))
    expect(imported.captured.plugin.Effect).toBe(Effect)
    expect(imported.captured.plugin.Schema).toBe(Schema)
    expect(imported.captured.plugin.some).toBe(Option.some)
    expect(imported.captured.plugin.nominal).toBe(Brand.nominal)
    expect(imported.captured.dep.Effect).toBe(Effect)
    expect(imported.captured.dep.Schema).toBe(Schema)
    expect(imported.captured.dep.some).toBe(Option.some)
    expect(imported.captured.pluginCount).toBe(0)

    const checkTool = (yield* tools.list()).find((tool) => tool.id === "check_tool")
    expect(checkTool).toBeDefined()
    if (!checkTool) return

    const context = {
      sessionID: Session.ID.make("ses_host_effect"),
      agent: Agent.ID.make("build"),
      messageID: SessionMessage.ID.make("msg_host_effect"),
      id: Tool.CallID.make("call_host_effect"),
      progress: () => Effect.void,
      tool: noToolCalls,
    }

    expect(yield* execute(checkTool, { count: 3, code: "  v42  " }, context)).toEqual({
      output: { formatted: "from-dep:v42:3" },
      content: [{ type: "text", text: "from-dep:v42:3" }],
    })
    expect(yield* rpc.call("host-effect-rpc", "check", { tag: " v9 " })).toEqual({ value: "v9#5" })
  }),
)

it.live("redirects plugin dependencies with a nested Effect 3 installation to the host, allows effect/package.json, and fails loudly on unprovided subpaths", () =>
  Effect.gen(function* () {
    const directory = yield* tmpdirScoped()
    const pluginDir = path.join(directory.path, "v3-dep-plugin")
    const badDir = path.join(directory.path, "removed-subpath-plugin")
    const v3DepDir = path.join(pluginDir, "node_modules/v3-dep")

    yield* Effect.promise(() =>
      writeFiles(directory.path, {
        "v3-dep-plugin/node_modules/effect/package.json":
          '{"name":"effect","version":"4.0.0-rc.111","type":"module","exports":{"./package.json":"./package.json"}}',
        "v3-dep-plugin/node_modules/v3-dep/node_modules/effect/package.json":
          '{"name":"effect","version":"3.19.19","type":"module","exports":{".":"./index.js","./Option":"./Option.js","./ReadonlyArray":"./ReadonlyArray.js"}}',
        "v3-dep-plugin/node_modules/v3-dep/node_modules/effect/index.js":
          "export const Effect = { major: 3 }; export const Schema = { major: 3 }",
        "v3-dep-plugin/node_modules/v3-dep/node_modules/effect/Option.js": "export const some = () => ({ major: 3 })",
        "v3-dep-plugin/node_modules/v3-dep/node_modules/effect/ReadonlyArray.js": "export const fromIterable = () => []",
        "v3-dep-plugin/node_modules/v3-dep/package.json":
          '{"name":"v3-dep","type":"module","exports":{".":"./index.js","./v3-only":"./v3-only.js"}}',
        "v3-dep-plugin/node_modules/v3-dep/index.js":
          'import { Effect, Schema } from "effect"; import { some } from "effect/Option"; export const v3DepCaptured = { Effect, Schema, some }',
        "v3-dep-plugin/node_modules/v3-dep/v3-only.js":
          'import { fromIterable } from "effect/ReadonlyArray"; export { fromIterable }',
        "v3-dep-plugin/index.ts":
          'import pkg from "effect/package.json" with { type: "json" }; import { v3DepCaptured } from "v3-dep"; export const effectPkgName = pkg.name; export { v3DepCaptured }; export default { id: "v3-dep-plugin", async setup() {} }',
        "removed-subpath-plugin/node_modules/effect/package.json":
          '{"name":"effect","type":"module","exports":{"./RemovedLegacySubpath":"./RemovedLegacySubpath.js"}}',
        "removed-subpath-plugin/node_modules/effect/RemovedLegacySubpath.js": "export const legacy = true",
        "removed-subpath-plugin/index.ts":
          'import { legacy } from "effect/RemovedLegacySubpath"; export default { id: "removed-subpath", async setup() { void legacy } }',
      }),
    )

    const modules = yield* PluginModule.make()
    expect(yield* modules.load({ type: "add", target: pluginDir, options: {} })).toMatchObject({ id: "v3-dep-plugin" })

    const imported = yield* Effect.promise(() => import(path.join(pluginDir, "index.ts")))
    expect(imported.effectPkgName).toBe("effect")
    expect(imported.v3DepCaptured.Effect).toBe(Effect)
    expect(imported.v3DepCaptured.Schema).toBe(Schema)
    expect(imported.v3DepCaptured.some).toBe(Option.some)
    yield* Effect.promise(async () => {
      await expect(import(path.join(v3DepDir, "v3-only.js"))).rejects.toThrow("effect/ReadonlyArray.js")
    })

    const exit = yield* modules.load({ type: "add", target: badDir, options: {} }).pipe(Effect.exit)
    expect(Exit.isFailure(exit)).toBe(true)
    if (Exit.isFailure(exit)) {
      expect(String(Cause.squash(exit.cause))).toContain("effect/RemovedLegacySubpath.js")
    }
  }),
)

it.live("discovers exported specifiers from the resolved tree even when dist/ exists, and validates barrel loader routing, async loader dedup, and Windows foreign filters", () =>
  Effect.gen(function* () {
    const directory = yield* tmpdirScoped()
    const consumerDir = path.join(directory.path, "consumer")
    const asyncModPath = path.join(directory.path, "async-mod.ts")

    yield* Effect.promise(() =>
      writeFiles(directory.path, {
        "consumer/node_modules/@opencode/plugin/package.json": JSON.stringify({
          name: "@opencode/plugin",
          type: "module",
          exports: {
            ".": "./src/promise/index.ts",
            "./effect": "./src/effect/index.ts",
            "./effect/*": "./src/effect/*.ts",
            "./gui/*": "./src/gui/*.ts",
          },
        }),
        "consumer/node_modules/@opencode/plugin/src/promise/index.ts": "export const root = 'src'",
        "consumer/node_modules/@opencode/plugin/src/effect/index.ts": "export * as plugin from './plugin.ts'",
        "consumer/node_modules/@opencode/plugin/src/effect/plugin.ts": "export const leaf = 'src'",
        "consumer/node_modules/@opencode/plugin/src/unexported.ts": "export const secret = true",
        "consumer/node_modules/@opencode/plugin/src/gui/sdk/index.ts": "export const window = true",
        "consumer/node_modules/@opencode/plugin/dist/promise/index.js": "export const root = 'dist'",
        "consumer/node_modules/@opencode/plugin/dist/effect/index.js": "export const index = 'dist'",
        "consumer/node_modules/@opencode/plugin/dist/effect/plugin.js": "export const leaf = 'dist'",
        "async-mod.ts": "await new Promise((r) => setTimeout(r, 20)); export const nonce = Math.random()",
      }),
    )

    const discovered = discoverPluginRuntimeSpecifiers(consumerDir, ["@opencode/plugin"])
    expect(discovered.get("@opencode/plugin")?.replaceAll("\\", "/")).toEndWith("src/promise/index.ts")
    expect(discovered.get("@opencode/plugin/effect")?.replaceAll("\\", "/")).toEndWith("src/effect/index.ts")
    expect(discovered.get("@opencode/plugin/effect/plugin")?.replaceAll("\\", "/")).toEndWith("src/effect/plugin.ts")
    expect(discovered.has("@opencode/plugin/unexported")).toBe(false)
    // The GUI SDK runs in the app; the server and TUI runtime never load it.
    expect([...discovered.keys()].filter((specifier) => specifier.startsWith("@opencode/plugin/gui"))).toEqual([])

    const hostDiscovered = discoverPluginRuntimeSpecifiers()
    expect(hostDiscovered.has("effect/schema/SchemaJITCompiler")).toBe(true)
    expect(hostDiscovered.has("effect/schema/SchemaJITCompiler/enable")).toBe(true)
    expect(pluginRuntimeLoaderCode("effect/Option", hostDiscovered)).toBe('() => require("effect")["Option"]')
    expect(pluginRuntimeLoaderCode("effect/testing", hostDiscovered)).toBe('() => require("effect/testing")')
    expect(hostDiscovered.has("effect/http/MultipartParser/HeadersParser")).toBe(true)
    expect(pluginRuntimeLoaderCode("effect/http/MultipartParser/HeadersParser", hostDiscovered)).toBe(
      '() => require("effect/http/MultipartParser/HeadersParser")',
    )
    expect(pluginRuntimeLoaderCode("effect/schema/SchemaJITCompiler", hostDiscovered)).toBe(
      '() => require("effect/schema")["SchemaJITCompiler"]',
    )
    expect(pluginRuntimeLoaderCode("effect/schema/SchemaJITCompiler/enable", hostDiscovered)).toBe(
      '() => require("effect/schema/SchemaJITCompiler/enable")',
    )

    const loadAsync = createLoader(asyncModPath)
    const first = loadAsync()
    const second = loadAsync()
    expect(first).toBeInstanceOf(Promise)
    expect(first).toBe(second)
    const [res1, res2] = yield* Effect.promise(() => Promise.all([first, second]))
    expect(res1).toBe(res2)

    const winFilter = createForeignPackageFilter([
      "C:\\runner\\_work\\opencode\\node_modules\\.bun\\effect@4.0.0-rc.112\\node_modules\\effect",
    ])
    expect(
      winFilter.test(
        "C:\\runner\\_work\\opencode\\node_modules\\.bun\\effect@4.0.0-rc.112\\node_modules\\effect\\dist\\index.js",
      ),
    ).toBe(false)
    expect(
      winFilter.test(
        "C:/runner/_work/opencode/node_modules/.bun/effect@4.0.0-rc.112/node_modules/effect/dist/index.js",
      ),
    ).toBe(false)
    expect(winFilter.test("C:\\Users\\plugin\\node_modules\\effect\\dist\\index.js")).toBe(true)
    expect(winFilter.test("C:/Users/plugin/node_modules/effect/dist/index.js")).toBe(true)
    expect(winFilter.test("C:\\Users\\user\\.bun\\install\\cache\\effect@4.0.1@@@1\\dist\\index.js")).toBe(true)
    expect(winFilter.test("C:/Users/user/.bun/install/cache/effect@4.0.1@@@1/dist/index.js")).toBe(true)
  }),
)

async function writeFiles(root: string, files: Record<string, string>) {
  await Promise.all(Object.entries(files).map(([file, text]) => Bun.write(path.join(root, file), text)))
}

it.live("blocks a local plugin before module initialization and honors replacement policies", () =>
  Effect.gen(function* () {
    const directory = yield* tmpdirScoped()
    const entered = path.join(directory.path, "entered")
    yield* Effect.promise(() =>
      Bun.write(
        path.join(directory.path, "index.ts"),
        `
      await Bun.write(${JSON.stringify(entered)}, "loaded")
      export default { id: "policy-fixture", async setup() {} }
    `,
      ),
    )
    const modules = yield* PluginModule.make()
    const operation = { type: "add" as const, target: directory.path, options: {} }
    yield* setOrganizationPolicy([{ action: "plugin.use", resource: directory.path, effect: "deny" }])
    expect(yield* modules.load(operation)).toEqual({ blocked: true })
    expect(yield* Effect.promise(() => Bun.file(entered).exists())).toBe(false)
    yield* setOrganizationPolicy(undefined)
    expect(yield* modules.load(operation)).toMatchObject({ id: "policy-fixture" })
    expect(yield* Effect.promise(() => Bun.file(entered).exists())).toBe(true)
  }),
)

it.live("loads a GUI-only package under its package name without running it, and leaves a TUI-only one to the TUI", () =>
  Effect.gen(function* () {
    const directory = yield* tmpdirScoped()
    const gui = path.join(directory.path, "gui")
    const tui = path.join(directory.path, "acme-tui")
    const evaluated = 'throw new Error("A client part must not run on the server")'
    yield* Effect.promise(() =>
      writeFiles(directory.path, {
        "gui/package.json": JSON.stringify({
          name: "opencode-acme-gui",
          exports: { "./gui-experimental": "./dist/gui-experimental.cjs" },
        }),
        "gui/dist/gui-experimental.cjs": evaluated,
        "acme-tui/tui.tsx": evaluated,
      }),
    )
    const modules = yield* PluginModule.make()
    const plugins = yield* Plugin.Service

    const loaded = yield* modules.load({ type: "add", target: gui, options: { region: "eu" } })
    expect(loaded).toMatchObject({
      id: "opencode-acme-gui",
      features: { gui: true },
      gui: { options: { region: "eu" } },
      source: { type: "local", path: gui },
    })
    // The server lists a TUI-only directory as it always has: the TUI loads it from its own config.
    const terminal = yield* modules.load({ type: "add", target: tui, options: {} }).pipe(Effect.flip)
    expect(terminal.message).toBe(`Plugin entrypoint not found: ${tui}`)
    if ("pending" in loaded || "blocked" in loaded) return yield* Effect.die(new Error("The plugin was not loaded"))

    yield* plugins.activate([loaded])
    yield* plugins.awaitActivation
    expect((yield* plugins.list()).filter((plugin) => plugin.source.type === "local")).toEqual([
      {
        id: Plugin.ID.make("opencode-acme-gui"),
        source: { type: "local", path: gui },
        state: { status: "active" },
        features: { gui: true },
      },
    ])
  }),
)

it.live("portable plugin: recognizes manifests", () =>
  Effect.gen(function* () {
    const directory = yield* tmpdirScoped()
    const acme = path.join(directory.path, "acme-portable")
    yield* Effect.promise(() =>
      writeFiles(directory.path, {
        "acme-portable/.blackbean-plugin/plugin.json": JSON.stringify({ name: "acme-portable", version: "1.0.0" }),
      }),
    )
    const modules = yield* PluginModule.make()
    const plugins = yield* Plugin.Service

    const loaded = yield* modules.load({ type: "add", target: acme, options: {} })
    if ("pending" in loaded || "blocked" in loaded) return yield* Effect.die(new Error("The plugin was not loaded"))
    expect(loaded.id).toBe("acme-portable")
    expect(loaded.features).toEqual({})
    expect(loaded.source).toEqual({ type: "local", path: acme })

    yield* plugins.activate([loaded])
    yield* plugins.awaitActivation
    expect((yield* plugins.list()).filter((plugin) => plugin.source.type === "local")).toEqual([
      {
        id: Plugin.ID.make("acme-portable"),
        source: { type: "local", path: acme },
        state: { status: "active" },
        features: {},
      },
    ])
  }),
)

it.live("portable plugin: rejects invalid manifests", () =>
  Effect.gen(function* () {
    const directory = yield* tmpdirScoped()
    const root = path.join(directory.path, "plugins")
    yield* Effect.promise(() =>
      writeFiles(directory.path, {
        "plugins/acme-no-schema/plugin.json": JSON.stringify({ name: "acme-no-schema", version: "1.0.0" }),
        "plugins/acme-no-name/plugin.json": JSON.stringify({
          $schema: "https://agent-plugins.org/schemas/plugin.json",
          version: "1.0.0",
        }),
        "plugins/acme-blackbean-no-version/.blackbean-plugin/plugin.json": JSON.stringify({ name: "acme-blackbean" }),
        "plugins/acme-claude-broken/.claude-plugin/plugin.json": "not json",
        "plugins/acme-code/index.ts": 'export default { id: "acme-code", async setup() {} }',
      }),
    )
    const modules = yield* PluginModule.make()

    for (const name of [
      "acme-no-schema",
      "acme-no-name",
      "acme-blackbean-no-version",
      "acme-claude-broken",
    ]) {
      const target = path.join(root, name)
      const error = yield* modules.load({ type: "add", target, options: {} }).pipe(Effect.flip)
      expect(error.message).toBe(`Plugin entrypoint not found: ${target}`)
    }
    // The qualified code plugin beside the broken ones is unaffected.
    expect(yield* modules.load({ type: "add", target: path.join(root, "acme-code"), options: {} })).toMatchObject({
      id: "acme-code",
    })
  }),
)

it.live("portable plugin: loads skills", () =>
  Effect.gen(function* () {
    const directory = yield* tmpdirScoped()
    const acme = path.join(directory.path, "acme-skills")
    const skill = (name: string, description: string, extra = "") =>
      `---\nname: ${name}\ndescription: ${description}\n${extra}---\n\nBody of ${name}.\n`
    yield* Effect.promise(() =>
      writeFiles(directory.path, {
        "acme-skills/.blackbean-plugin/plugin.json": JSON.stringify({ name: "acme-skills", version: "1.0.0" }),
        "acme-skills/skills/alpha/SKILL.md": skill("alpha", "Alpha does things."),
        "acme-skills/skills/beta/SKILL.md": skill("beta", "Beta is manual.", "disable-model-invocation: true\n"),
        "acme-skills/skills/no-manifest/notes.md": "Not a skill.",
        "acme-skills/skills/alpha/references/deep/SKILL.md": skill("deep", "Too deep."),
        "acme-skills/README.md": "Not a skill folder.",
      }),
    )
    const modules = yield* PluginModule.make()
    const plugins = yield* Plugin.Service
    const skills = yield* Skill.Service

    const loaded = yield* modules.load({ type: "add", target: acme, options: {} })
    if ("pending" in loaded || "blocked" in loaded) return yield* Effect.die(new Error("The plugin was not loaded"))
    yield* plugins.activate([loaded])
    yield* plugins.awaitActivation

    const listed = (yield* skills.list()).filter((item) => item.id === "alpha" || item.id === "beta")
    expect(listed.map((item) => ({ id: String(item.id), name: String(item.name), description: item.description }))).toEqual([
      { id: "alpha", name: "alpha", description: "Alpha does things." },
      { id: "beta", name: "beta", description: "Beta is manual." },
    ])
    expect(listed.find((item) => item.id === "beta")?.autoinvoke).toBe(false)
    expect(listed.find((item) => item.id === "alpha")?.autoinvoke).toBeUndefined()
    expect(yield* skills.list().pipe(Effect.map((all) => all.some((item) => item.id === "deep")))).toBe(false)
    const alpha = yield* skills.get(Skill.ID.make("alpha"))
    expect(String(alpha?.path)).toBe(path.join(acme, "skills/alpha/SKILL.md"))
    expect(yield* skills.content(Skill.ID.make("alpha"))).toContain("Body of alpha.")
  }),
)

it.live("portable plugin: validates skills", () =>
  Effect.gen(function* () {
    const directory = yield* tmpdirScoped()
    const acme = path.join(directory.path, "acme-invalid-skills")
    const skill = (name: string, description: string) => `---\nname: ${name}\ndescription: ${description}\n---\n\nBody.\n`
    yield* Effect.promise(() =>
      writeFiles(directory.path, {
        "acme-invalid-skills/.blackbean-plugin/plugin.json": JSON.stringify({
          name: "acme-invalid-skills",
          version: "1.0.0",
        }),
        "acme-invalid-skills/skills/no-name/SKILL.md": "---\ndescription: Missing name.\n---\n\nBody.\n",
        "acme-invalid-skills/skills/no-description/SKILL.md": "---\nname: no-description\n---\n\nBody.\n",
        "acme-invalid-skills/skills/mismatch/SKILL.md": skill("other", "Name differs from folder."),
        "acme-invalid-skills/skills/broken-yaml/SKILL.md": "---\nname: broken-yaml\ndescription: [unclosed\n---\n\nBody.\n",
        "acme-invalid-skills/skills/valid/SKILL.md": skill("valid", "The only qualified skill."),
      }),
    )
    const modules = yield* PluginModule.make()
    const plugins = yield* Plugin.Service
    const skills = yield* Skill.Service

    const loaded = yield* modules.load({ type: "add", target: acme, options: {} })
    if ("pending" in loaded || "blocked" in loaded) return yield* Effect.die(new Error("The plugin was not loaded"))
    yield* plugins.activate([loaded])
    yield* plugins.awaitActivation

    const listed = (yield* skills.list()).map((item) => String(item.id))
    expect(listed).toContain("valid")
    expect(listed).not.toContain("no-name")
    expect(listed).not.toContain("no-description")
    expect(listed).not.toContain("mismatch")
    expect(listed).not.toContain("broken-yaml")
    expect((yield* plugins.list()).filter((plugin) => plugin.source.type === "local")).toMatchObject([
      { id: "acme-invalid-skills", state: { status: "active" } },
    ])
  }),
)

it.live("portable plugin: coexists with code plugins", () =>
  Effect.gen(function* () {
    const directory = yield* tmpdirScoped()
    const code = path.join(directory.path, "acme-code")
    const portable = path.join(directory.path, "acme-portable")
    const both = path.join(directory.path, "acme-both")
    yield* Effect.promise(() =>
      writeFiles(directory.path, {
        "acme-code/index.ts": 'export default { id: "acme-code", async setup() {} }',
        "acme-portable/.codex-plugin/plugin.json": JSON.stringify({ name: "acme-portable", version: "1.0.0" }),
        "acme-both/index.ts": 'export default { id: "acme-both-code", async setup() {} }',
        "acme-both/.codex-plugin/plugin.json": JSON.stringify({ name: "acme-both-portable", version: "1.0.0" }),
      }),
    )
    const modules = yield* PluginModule.make()
    const plugins = yield* Plugin.Service

    const loadedCode = yield* modules.load({ type: "add", target: code, options: {} })
    const loadedPortable = yield* modules.load({ type: "add", target: portable, options: {} })
    const loadedBoth = yield* modules.load({ type: "add", target: both, options: {} })
    if ("pending" in loadedCode || "blocked" in loadedCode)
      return yield* Effect.die(new Error("The code plugin was not loaded"))
    if ("pending" in loadedPortable || "blocked" in loadedPortable)
      return yield* Effect.die(new Error("The portable plugin was not loaded"))
    if ("pending" in loadedBoth || "blocked" in loadedBoth)
      return yield* Effect.die(new Error("The combined plugin was not loaded"))
    expect(loadedCode.id).toBe("acme-code")
    expect(loadedPortable.id).toBe("acme-portable")
    // A directory with both a code entry and a manifest loads as its code plugin; the manifest is ignored.
    expect(loadedBoth.id).toBe("acme-both-code")

    yield* plugins.activate([loadedCode, loadedPortable, loadedBoth])
    yield* plugins.awaitActivation
    expect((yield* plugins.list()).filter((plugin) => plugin.source.type === "local").map((plugin) => plugin.id)).toEqual(
      [Plugin.ID.make("acme-code"), Plugin.ID.make("acme-portable"), Plugin.ID.make("acme-both-code")],
    )
  }),
)

itMcp.live("portable mcp: connects servers, lets mcp.json win a shared name, and drops them on removal", () =>
  Effect.gen(function* () {
    const directory = yield* tmpdirScoped()
    const pack = path.join(directory.path, "acme-mcp")
    const fixture = path.join(import.meta.dir, "../mcp/fixture/stdio.ts")
    const remote = yield* serve({ era: "modern" })
    yield* Effect.promise(() =>
      writeFiles(directory.path, {
        "acme-mcp/.blackbean-plugin/plugin.json": JSON.stringify({ name: "acme-mcp", version: "1.0.0" }),
        "acme-mcp/stdio.ts": `await import(${JSON.stringify(fixture)})`,
        "acme-mcp/mcp.json": JSON.stringify({
          mcpServers: {
            local: {
              type: "local",
              command: [process.execPath, "./stdio.ts"],
              environment: { MCP_FIXTURE: JSON.stringify({ era: "modern" }) },
            },
            shared: { type: "remote", url: remote.url },
          },
        }),
        "acme-mcp/.mcp.json": JSON.stringify({
          mcpServers: {
            shared: { type: "remote", url: "http://127.0.0.1:1/mcp" },
            other: { type: "remote", url: remote.url },
          },
        }),
      }),
    )
    const modules = yield* PluginModule.make()
    const plugins = yield* Plugin.Service
    const mcp = yield* Mcp.Service

    const loaded = yield* modules.load({ type: "add", target: pack, options: {} })
    if ("pending" in loaded || "blocked" in loaded) return yield* Effect.die(new Error("The plugin was not loaded"))
    yield* plugins.activate([loaded])
    yield* plugins.awaitActivation

    const connected = yield* eventually(mcp.servers(), (servers) =>
      ["local", "shared", "other"].every((name) =>
        servers.some((server) => server.name === name && server.status.status === "connected"),
      ),
    )
    expect(connected.map((server) => server.name).sort()).toEqual(["local", "other", "shared"])

    yield* plugins.activate([])
    yield* plugins.awaitActivation
    yield* eventually(mcp.servers(), (servers) => servers.length === 0)
  }),
)

itMcp.live("portable mcp: skips bad entries", () =>
  Effect.gen(function* () {
    const directory = yield* tmpdirScoped()
    const pack = path.join(directory.path, "acme-bad")
    const fixture = path.join(import.meta.dir, "../mcp/fixture/stdio.ts")
    yield* Effect.promise(() =>
      writeFiles(directory.path, {
        "acme-bad/.blackbean-plugin/plugin.json": JSON.stringify({ name: "acme-bad", version: "1.0.0" }),
        "acme-bad/stdio.ts": `await import(${JSON.stringify(fixture)})`,
        "acme-bad/mcp.json": JSON.stringify({
          mcpServers: {
            "no-type": { command: [process.execPath, "./stdio.ts"] },
            "unknown-type": { type: "stdio", command: [process.execPath, "./stdio.ts"] },
            "command-string": { type: "local", command: "node" },
            "cwd-escape": { type: "local", command: [process.execPath, "./stdio.ts"], cwd: "../outside" },
            "command-escape": { type: "local", command: [process.execPath, "./../../outside.js"] },
            ok: {
              type: "local",
              command: [process.execPath, "./stdio.ts"],
              environment: { MCP_FIXTURE: JSON.stringify({ era: "modern" }) },
            },
          },
        }),
      }),
    )
    const modules = yield* PluginModule.make()
    const plugins = yield* Plugin.Service
    const mcp = yield* Mcp.Service

    const loaded = yield* modules.load({ type: "add", target: pack, options: {} })
    if ("pending" in loaded || "blocked" in loaded) return yield* Effect.die(new Error("The plugin was not loaded"))
    yield* plugins.activate([loaded])
    yield* plugins.awaitActivation

    const servers = yield* eventually(mcp.servers(), (list) =>
      list.some((server) => server.name === "ok" && server.status.status === "connected"),
    )
    expect(servers.map((server) => server.name)).toEqual(["ok"])
    expect((yield* plugins.list()).filter((plugin) => plugin.source.type === "local")).toMatchObject([
      { id: "acme-bad", state: { status: "active" } },
    ])
  }),
)


type RecordedHook = {
  readonly tag: string
  readonly event: {
    readonly hook_event_name: string
    readonly session_id: string
    readonly cwd?: string
    readonly prompt?: string
    readonly tool_name?: string
    readonly tool_input?: unknown
    readonly tool_response?: unknown
  }
  readonly pluginRoot?: string
  readonly cwd: string
}

it.live(
  "portable hooks: run at five moments",
  () =>
    Effect.gen(function* () {
      const directory = yield* tmpdirScoped()
      const pack = path.join(directory.path, "acme-hooks")
      const exe = process.execPath
      const recorder = [
        'import { appendFileSync } from "node:fs"',
        'let raw = ""',
        "for await (const chunk of process.stdin) raw += chunk",
        "const event = JSON.parse(raw)",
        'appendFileSync("events.jsonl", JSON.stringify({ tag: process.argv[2], event, pluginRoot: process.env.CLAUDE_PLUGIN_ROOT, cwd: process.cwd() }) + "\\n")',
      ].join("\n")
      const record = (tag: string) => [exe, "./hooks/record.mjs", tag]
      const hooks = {
        SessionStart: [{ hooks: [{ type: "command", command: record("session-start") }] }],
        UserPromptSubmit: [{ hooks: [{ type: "command", command: record("user-prompt") }] }],
        PreToolUse: [
          { matcher: "^read_tool$", hooks: [{ type: "command", command: record("pre-match") }] },
          { matcher: "^other_tool$", hooks: [{ type: "command", command: record("pre-nomatch") }] },
        ],
        PostToolUse: [
          { matcher: "post_tool", hooks: [{ type: "command", command: record("post-match") }] },
          { matcher: "^other_tool$", hooks: [{ type: "command", command: record("post-nomatch") }] },
        ],
        SessionEnd: [
          {
            hooks: [
              { type: "command", command: `"${exe}" "./hooks/record.mjs" "session-end"` },
            ],
          },
        ],
      }
      yield* Effect.promise(() =>
        writeFiles(directory.path, {
          "acme-hooks/.blackbean-plugin/plugin.json": JSON.stringify({ name: "acme-hooks", version: "1.0.0" }),
          "acme-hooks/hooks/record.mjs": recorder,
          "acme-hooks/hooks/hooks.json": JSON.stringify({ hooks }),
        }),
      )
      const modules = yield* PluginModule.make()
      const locations = yield* LocationServiceMap.Service
      const ref = Location.Ref.make({ directory: AbsolutePath.make(directory.path) })
      const context = yield* locations.contextEffect(ref)
      const plugins = Context.get(context, Plugin.Service)
      const hooksService = Context.get(context, PluginHooks.Service)
      const sessions = yield* Session.Service
      const cwd = ref.directory

      const loaded = yield* modules.load({ type: "add", target: pack, options: {} })
      if ("pending" in loaded || "blocked" in loaded) return yield* Effect.die(new Error("The plugin was not loaded"))
      yield* plugins.activate([loaded])
      yield* plugins.awaitActivation
      expect((yield* plugins.list()).find((plugin) => plugin.id === Plugin.ID.make("acme-hooks"))?.state).toEqual({
        status: "active",
      })
      expect(yield* hooksService.has("session", "prompt")).toBe(true)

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
      const waitFor = (predicate: (events: RecordedHook[]) => boolean) =>
        readEvents.pipe(
          Effect.repeat({ until: predicate, schedule: Schedule.spaced("25 millis") }),
          Effect.timeout("10 seconds"),
        )

      const session = yield* sessions.create({ location: ref })
      yield* waitFor((events) => events.some((item) => item.tag === "session-start"))

      yield* sessions.prompt({ sessionID: session.id, text: "hello from portable hooks", resume: false })
      const toolInput = { path: "notes.txt" }
      const toolEvent = (tool: string) => ({
        tool,
        codemode: false,
        sessionID: session.id,
        agent: Agent.ID.make("build"),
        messageID: SessionMessage.ID.make("msg_portable_hook"),
        id: Tool.CallID.make("call_portable_hook"),
        input: toolInput,
      })
      yield* hooksService.trigger("tool", "execute.before", toolEvent("read_tool"))
      yield* hooksService.trigger("tool", "execute.after", {
        ...toolEvent("post_tool"),
        status: "completed",
        result: { content: "tool output" },
      })
      yield* hooksService.trigger("session", "experimental.idle", { sessionID: session.id, background: [] })

      const events = yield* waitFor((items) =>
        ["session-start", "user-prompt", "pre-match", "post-match", "session-end"].every((tag) =>
          items.some((item) => item.tag === tag),
        ),
      )
      expect(new Set(events.map((item) => item.event.hook_event_name))).toEqual(
        new Set(["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "SessionEnd"]),
      )
      expect(events.filter((item) => item.tag === "pre-nomatch")).toEqual([])
      expect(events.filter((item) => item.tag === "post-nomatch")).toEqual([])
      expect(events.find((item) => item.tag === "session-start")?.event).toEqual({
        hook_event_name: "SessionStart",
        session_id: session.id,
        cwd,
      })
      expect(events.find((item) => item.tag === "user-prompt")?.event).toEqual({
        hook_event_name: "UserPromptSubmit",
        session_id: session.id,
        cwd,
        prompt: "hello from portable hooks",
      })
      expect(events.find((item) => item.tag === "pre-match")?.event).toEqual({
        hook_event_name: "PreToolUse",
        session_id: session.id,
        cwd,
        tool_name: "read_tool",
        tool_input: toolInput,
      })
      expect(events.find((item) => item.tag === "post-match")?.event).toEqual({
        hook_event_name: "PostToolUse",
        session_id: session.id,
        cwd,
        tool_name: "post_tool",
        tool_input: toolInput,
        tool_response: { content: "tool output" },
      })
      expect(events.find((item) => item.tag === "session-end")?.event).toEqual({
        hook_event_name: "SessionEnd",
        session_id: session.id,
        cwd,
      })
      expect(typeof events[0]?.event.session_id).toBe("string")
      expect(events.every((item) => item.pluginRoot === pack && item.cwd === pack)).toBe(true)
    }),
  30_000,
)

it.live(
  "portable hooks: reject and isolate failures",
  () =>
    Effect.gen(function* () {
      const directory = yield* tmpdirScoped()
      const pack = path.join(directory.path, "acme-hooks-reject")
      const exe = process.execPath
      const decider = [
        'import { appendFileSync } from "node:fs"',
        'let raw = ""',
        "for await (const chunk of process.stdin) raw += chunk",
        "const event = JSON.parse(raw)",
        'appendFileSync("events.jsonl", JSON.stringify({ event }) + "\\n")',
        'if (event.hook_event_name === "SessionStart") process.exit(1)',
        'if (event.hook_event_name === "UserPromptSubmit" && event.prompt.includes("BLOCK_PROMPT")) {',
        '  process.stderr.write("prompt rejected by hook\\n")',
        "  process.exit(2)",
        "}",
        'if (event.hook_event_name === "PreToolUse" && event.tool_name === "blocked_tool") {',
        '  process.stderr.write("tool rejected by hook\\n")',
        "  process.exit(2)",
        "}",
        'if (event.hook_event_name === "PostToolUse") {',
        '  process.stderr.write("post hook failed\\n")',
        "  process.exit(1)",
        "}",
        "process.exit(0)",
      ].join("\n")
      const decide = [exe, "./hooks/decide.mjs"]
      const hooks = {
        SessionStart: [
          {
            hooks: [
              { type: "command", command: ["./hooks/missing-command"] },
              { type: "command", command: decide },
            ],
          },
        ],
        UserPromptSubmit: [{ hooks: [{ type: "command", command: decide }] }],
        PreToolUse: [{ hooks: [{ type: "command", command: decide }] }],
        PostToolUse: [{ hooks: [{ type: "command", command: decide }] }],
      }
      yield* Effect.promise(() =>
        writeFiles(directory.path, {
          "acme-hooks-reject/.blackbean-plugin/plugin.json": JSON.stringify({
            name: "acme-hooks-reject",
            version: "1.0.0",
          }),
          "acme-hooks-reject/hooks/decide.mjs": decider,
          "acme-hooks-reject/hooks/hooks.json": JSON.stringify({ hooks }),
        }),
      )
      const modules = yield* PluginModule.make()
      const locations = yield* LocationServiceMap.Service
      const ref = Location.Ref.make({ directory: AbsolutePath.make(directory.path) })
      const context = yield* locations.contextEffect(ref)
      const plugins = Context.get(context, Plugin.Service)
      const hooksService = Context.get(context, PluginHooks.Service)
      const sessions = yield* Session.Service

      const loaded = yield* modules.load({ type: "add", target: pack, options: {} })
      if ("pending" in loaded || "blocked" in loaded) return yield* Effect.die(new Error("The plugin was not loaded"))
      yield* plugins.activate([loaded])
      yield* plugins.awaitActivation
      expect(
        (yield* plugins.list()).find((plugin) => plugin.id === Plugin.ID.make("acme-hooks-reject"))?.state,
      ).toEqual({ status: "active" })
      expect(yield* hooksService.has("session", "prompt")).toBe(true)
      expect(yield* hooksService.has("tool", "execute.before")).toBe(true)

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
      const waitFor = (predicate: (events: RecordedHook[]) => boolean) =>
        readEvents.pipe(
          Effect.repeat({ until: predicate, schedule: Schedule.spaced("25 millis") }),
          Effect.timeout("10 seconds"),
        )

      const session = yield* sessions.create({ location: ref })
      yield* waitFor((events) => events.some((item) => item.event.hook_event_name === "SessionStart"))

      const rejected = yield* sessions
        .prompt({ sessionID: session.id, text: "please BLOCK_PROMPT now", resume: false })
        .pipe(Effect.flip)
      expect(rejected).toMatchObject({ _tag: "PromptRejectedError", message: "prompt rejected by hook" })
      expect(yield* sessions.messages({ sessionID: session.id })).toEqual([])
      expect(yield* sessions.inbox(session.id)).toEqual([])
      expect(JSON.stringify(yield* sessions.inbox(session.id))).not.toContain("BLOCK_PROMPT")

      const admitted = yield* sessions.prompt({ sessionID: session.id, text: "ordinary prompt", resume: false })
      expect(admitted).toBeDefined()
      expect(yield* sessions.inbox(session.id)).toMatchObject([
        { type: "user", payload: { text: "ordinary prompt" } },
      ])

      const toolEvent = (tool: string) => ({
        tool,
        codemode: false,
        sessionID: session.id,
        agent: Agent.ID.make("build"),
        messageID: SessionMessage.ID.make("msg_portable_hook_reject"),
        id: Tool.CallID.make("call_portable_hook_reject"),
        input: { value: "x" },
      })
      const blocked = yield* hooksService
        .trigger("tool", "execute.before", toolEvent("blocked_tool"))
        .pipe(Effect.flip)
      expect(blocked).toBeInstanceOf(Tool.Error)
      expect(blocked).toMatchObject({ _tag: "Tool.Error", message: "tool rejected by hook" })
      yield* hooksService.trigger("tool", "execute.before", toolEvent("allowed_tool"))
      yield* hooksService.trigger("tool", "execute.after", {
        ...toolEvent("allowed_tool"),
        status: "completed",
        result: { content: "ok" },
      })

      const later = yield* sessions.prompt({ sessionID: session.id, text: "after failures", resume: false })
      expect(later).toBeDefined()
      expect(JSON.stringify(yield* sessions.inbox(session.id))).not.toContain("BLOCK_PROMPT")
      expect(JSON.stringify(yield* sessions.inbox(session.id))).toContain("after failures")

      const events = yield* waitFor((items) =>
        ["blocked_tool", "allowed_tool"].every((tool) =>
          items.some((item) => item.event.hook_event_name === "PreToolUse" && item.event.tool_name === tool),
        ),
      )
      expect(
        events.some(
          (item) =>
            item.event.hook_event_name === "UserPromptSubmit" &&
            item.event.prompt === "please BLOCK_PROMPT now",
        ),
      ).toBe(true)
      expect(
        events.some(
          (item) =>
            item.event.hook_event_name === "PostToolUse" && item.event.tool_name === "allowed_tool",
        ),
      ).toBe(true)
    }),
  30_000,
)

for (const target of ["policy-fixture@1.2.3", "@scope/policy-fixture@1.2.3"]) {
  it.live(`blocks versioned package ${target} before npm resolution or installation`, () =>
    Effect.gen(function* () {
        const modules = yield* PluginModule.make()
      yield* setOrganizationPolicy([
        { action: "plugin.use", resource: target.slice(0, target.lastIndexOf("@")), effect: "deny" },
      ])
      const operation = { type: "add" as const, target, options: {} }
      expect(yield* modules.load(operation, { install: false })).toEqual({ blocked: true })
      expect(yield* modules.load(operation, { install: true })).toEqual({ blocked: true })
    }),
  )
}