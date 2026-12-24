export * as Config from "./config.js"

import { makeLocationNode } from "@opencode/util/effect/app-node"
import path from "path"
import { isDeepStrictEqual } from "node:util"
import { isRecord } from "@opencode/util/record"
import { applyEdits, modify, type ParseError, parse } from "jsonc-parser"
import { Context, Effect, FiberHandle, FiberMap, Layer, Option, PubSub, Ref, Schema, Semaphore, Stream } from "effect"
import { Directory, Document, Info, type Patch, type Entry, Event } from "@opencode/schema/config"
import { ConfigProvider } from "@opencode/schema/config/provider"
import { App } from "./app.js"
import { Credential } from "./credential.js"
import { FlagResolve } from "./flag/resolve.js"
import { Bus } from "./bus.js"
import { Watcher } from "./filesystem/watcher.js"
import { FSUtil } from "@opencode/util/fs-util"
import { Global } from "@opencode/util/global"
import { Location } from "./location.js"
import { AbsolutePath } from "./schema.js"
import { ConfigVariable } from "./config/variable.js"
import { ConfigNormalize } from "./config/normalize.js"
import { ConfigDiscovery } from "./config/discovery.js"
import { ConfigWatch } from "./config/watch.js"
import { ConfigIntegration } from "./config/integration.js"
import { ManagedPolicy } from "./managed-policy.js"
import { Connection } from "@opencode/schema/connection"
import { WellKnown } from "./wellknown.js"
import { AppProcess } from "@opencode/util/process"
import { ChildProcess } from "effect/process"

const decodeOptions = { errors: "all", onExcessProperty: "ignore" } as const
const decodeInfo = Schema.decodeUnknownOption(Info, decodeOptions)

// All Locations in one server edit the same global document. Serialize their read-modify-write
// operations, and notify already open projects even when filesystem watching is unavailable.
const writers = new WeakMap<Global.Interface, { lock: Semaphore.Semaphore; readers: Set<Effect.Effect<void>> }>()

export const refreshConnections = (global: Global.Interface) =>
  Effect.suspend(() =>
    Effect.forEach(writers.get(global)?.readers ?? [], (read) => read, { discard: true, concurrency: "unbounded" }),
  )

export function latest<K extends keyof Info>(entries: readonly Entry[], key: K): Info[K] | undefined {
  return entries.findLast((entry): entry is Document => entry.type === "document" && entry.info[key] !== undefined)
    ?.info[key]
}

/** The selection belongs to the user, not to a project, remote integration or managed policy. */
export function modelList(entries: readonly Entry[]): ConfigProvider.ModelList | undefined {
  const root = entries.find((entry) => entry.type === "directory" && entry.experimental?.global)
  if (!root || root.type !== "directory") return
  const lists = entries.flatMap((entry) =>
    entry.type === "document" &&
    entry.path &&
    path.dirname(entry.path) === root.path &&
    entry.info.experimental?.model_list
      ? [entry.info.experimental.model_list]
      : [],
  )
  if (lists.length < 2) return lists[0]
  const providers = lists.flatMap((list) => Object.entries(list))
  return Object.fromEntries(
    Array.from(
      Map.groupBy(providers, ([id]) => id),
      ([id, group]) => [id, Object.fromEntries(group.flatMap(([, models]) => Object.entries(models)))],
    ),
  )
}

/** Parses an inline JSON/JSONC config string into a Document without filesystem or Location services. */
export function parseInline(text: string): Option.Option<Document> {
  const errors: ParseError[] = []
  const input: unknown = parse(ConfigVariable.substituteEnv(text), errors, { allowTrailingComma: true })
  if (errors.length) return Option.none()
  const result = ConfigNormalize.normalize(input)
  if (result.type === "rejected") return Option.none()
  return Option.map(decodeInfo(result.encoded), (info) => new Document({ type: "document", info }))
}

export type IntegrationResult = ConfigIntegration.IntegrationResult

export interface Interface {
  /** Returns location config documents and discovery sources from lowest to highest priority. */
  readonly entries: () => Effect.Effect<Entry[]>
  /** Compatibility roots consumed by internal compatibility plugins. */
  readonly compatibility?: () => Effect.Effect<{
    readonly claude: readonly AbsolutePath[]
    readonly agents: readonly AbsolutePath[]
  }>
  /**
   * Streams raw filesystem updates under config roots. Config owns root
   * topology and watch reconciliation; domain owners filter this feed for the
   * source files they parse and rebuild their own state.
   */
  readonly changes: () => Stream.Stream<Watcher.Update>
  readonly observeEntries?: (refresh: Effect.Effect<void>) => Effect.Effect<() => void>
  /** Updates supported global config fields while preserving unrelated JSONC content. */
  readonly update?: (patch: Patch, initializeModels?: boolean) => Effect.Effect<void, FSUtil.Error>
  readonly removeCredentialModels?: (id: Credential.ID) => Effect.Effect<void, FSUtil.Error>
  readonly groupModelSpeeds?: (
    speeds: readonly { provider: string; id: string; base: string }[],
  ) => Effect.Effect<void, FSUtil.Error>
  /**
   * Replaces, or clears with `undefined`, the document an integration connection contributes. It loads right after
   * managed policies: its settings layer below remote, user, and project config, while its policies outrank theirs.
   * Changing it reloads config like any other source.
   */
  readonly integration?: (
    integrationID: ConfigIntegration.Document["integrationID"],
    document: ConfigIntegration.Document | undefined,
  ) => Effect.Effect<IntegrationResult>
}

export const Options = Schema.Struct({
  project: Schema.optional(Schema.Boolean),
  // false skips the system and global config dirs, ~/.claude, and ~/.agents;
  // wellknown, file, and content entries still load.
  global: Schema.optional(Schema.Boolean),
  system: Schema.optional(Schema.Union([Schema.Boolean, Schema.String])),
  // false skips ~/.claude and project .claude dirs.
  claude: Schema.optional(Schema.Boolean),
  file: Schema.optional(Schema.String),
  content: Schema.optional(Schema.String),
})
export type Options = typeof Options.Type

export class Service extends Context.Service<Service, Interface>()("@opencode/Config") {}

export interface TestInterface extends Interface {
  /** Replaces the entries returned by subsequent entries() calls. */
  readonly setEntries: (entries: Entry[]) => Effect.Effect<void>
  /** Emits one filesystem update to every changes() subscriber. */
  readonly emitChange: (update: Watcher.Update) => Effect.Effect<void>
}

export class Test extends Context.Service<Test, TestInterface>()("@opencode/Config/Test") {}

/** In-memory config for tests: static entries with replaceable state and a test-driven change feed. */
export const testLayer = (
  initial: Entry[] = [],
  compatibility: { readonly claude: readonly AbsolutePath[]; readonly agents: readonly AbsolutePath[] } = {
    claude: [],
    agents: [],
  },
) =>
  Layer.effectContext(
    Effect.gen(function* () {
      const entries = yield* Ref.make(initial)
      const integrations = yield* Ref.make(new Map<string, ConfigIntegration.Document>())
      const updates = yield* PubSub.unbounded<Watcher.Update>()
      const service = Test.of({
        entries: () =>
          Effect.all([Ref.get(integrations), Ref.get(entries)]).pipe(
            Effect.map(([documents, entries]) => [...documents.values(), ...entries]),
          ),
        compatibility: () => Effect.succeed(compatibility),
        changes: () => Stream.fromPubSub(updates),
        setEntries: (next) => Ref.set(entries, next),
        emitChange: (update) => PubSub.publish(updates, update).pipe(Effect.asVoid),
        integration: (integrationID, document) =>
          Ref.update(integrations, (current) => {
            // Like config, keeps the document it holds when handed a deep-equal one.
            if (isDeepStrictEqual(current.get(integrationID), document)) return current
            const next = new Map(current)
            next.delete(integrationID)
            return document ? next.set(integrationID, document) : next
          }).pipe(
            Effect.andThen(Ref.get(integrations)),
            Effect.map((documents): IntegrationResult => {
              const document = documents.get(integrationID)
              return document ? { _tag: "Applied", document } : { _tag: "Cleared" }
            }),
          ),
      })
      return Context.empty().pipe(Context.add(Service, service), Context.add(Test, service))
    }),
  )

export const layer = (options?: Options) =>
  Layer.effect(
    Service,
    Effect.gen(function* () {
      const fs = yield* FSUtil.Service
      const location = yield* Location.Service
      const watcher = yield* Watcher.Service
      const bus = yield* Bus.Service
      const credentials = yield* Credential.Service
      const globalService = yield* Global.Service
      const wellknown = yield* WellKnown.Service
      const processes = yield* AppProcess.Service
      const app = yield* App.Service
      const overrides = yield* FlagResolve.Overrides
      const integrations = new Map<string, ConfigIntegration.Document>()
      const entryObservers = new Set<Effect.Effect<void>>()
      // Integrations set their documents from outside this layer, so their reloads run with its services.
      const context = yield* Effect.context<FSUtil.Service | Global.Service | Location.Service>()
      const reloadLock = Semaphore.makeUnsafe(1)
      const writer = writers.get(globalService) ?? {
        lock: Semaphore.makeUnsafe(1),
        readers: new Set<Effect.Effect<void>>(),
      }
      writers.set(globalService, writer)
      const parseInfo = Effect.fn("Config.parseInfo")(function* (text: string, source: string) {
        const errors: ParseError[] = []
        const input: unknown = parse(text, errors, { allowTrailingComma: true })
        if (errors.length) {
          yield* Effect.logWarning("configuration normalization diagnostic", {
            source,
            path: "$",
            kind: "invalid",
            action: "rejected malformed JSON or JSONC document",
          })
          return
        }
        const result = ConfigNormalize.normalize(input)
        // Every reload repeats routine notes. Rejected configs and dropped malformed or removed settings need a warning.
        yield* Effect.forEach(result.diagnostics, (diagnostic) => {
          const warn = result.type === "rejected" || diagnostic.kind === "invalid" || diagnostic.kind === "removed"
          const log = warn ? Effect.logWarning : Effect.logDebug
          return log("configuration normalization diagnostic", {
            source,
            path: diagnostic.path[0] === "$" ? "$" : `$.${diagnostic.path.join(".")}`,
            kind: diagnostic.kind,
            action: diagnostic.message,
          })
        })
        if (result.type === "rejected") return
        const info = Option.getOrUndefined(decodeInfo(result.encoded))
        if (info) return info
        yield* Effect.logWarning("configuration normalization diagnostic", {
          source,
          path: "$",
          kind: "invalid",
          action: "rejected canonical configuration after final validation",
        })
      })

      const loadFile = Effect.fnUntraced(function* (filepath: string, references: Set<string>) {
        const text = yield* fs.readFileStringSafe(filepath)
        if (text === undefined) return
        references.add(filepath)
        const substituted = yield* ConfigVariable.substitute({ type: "path", path: filepath, text, references })
        const info = yield* parseInfo(substituted, filepath)
        if (!info) return
        return new Document({ type: "document", path: AbsolutePath.make(filepath), info })
      })

      const loadWellknownEntry = Effect.fnUntraced(function* (entry: WellKnown.Entry, references: Set<string>) {
        const auth = entry.manifest.auth
        const credential = (yield* credentials.list(entry.integrationID)).at(-1)
        const variables = auth && credential?.value.type === "key" ? { [auth.env]: credential.value.key } : undefined
        // Logging out drops the saved remote config, so the source supplies nothing until a fresh fetch succeeds.
        if (!variables) return yield* wellknown.clearCached(entry.origin).pipe(Effect.as([]))
        // A failed refresh keeps the last resolved config so remote providers and allowlists do not disappear.
        const configs = yield* wellknown
          .resolve(entry, variables)
          .pipe(
            Effect.catch((error) =>
              Effect.logWarning("failed to load wellknown config", { source: entry.origin, error }).pipe(
                Effect.andThen(wellknown.cached(entry.origin)),
              ),
            ),
          )
        return yield* Effect.forEach(configs, (config) =>
          ConfigVariable.substitute({
            type: "virtual",
            source: entry.origin,
            dir: entry.origin,
            text: JSON.stringify(config),
            env: variables,
            references,
          }).pipe(
            Effect.flatMap((text) => parseInfo(text, entry.origin)),
            Effect.map((info) =>
              info
                ? new ConfigIntegration.WellKnownDocument({
                    type: "document",
                    info,
                    integrationID: entry.integrationID,
                  })
                : undefined,
            ),
          ),
        ).pipe(Effect.map((documents) => documents.filter((document) => document !== undefined)))
      })

      const loadWellknown = Effect.fn("Config.loadWellknown")(function* (references: Set<string>) {
        const entries = yield* wellknown
          .entries()
          .pipe(
            Effect.catch((error) =>
              Effect.logWarning("failed to discover wellknown config", { error }).pipe(Effect.as([] as const)),
            ),
          )
        return yield* Effect.forEach(entries, (entry) =>
          loadWellknownEntry(entry, references).pipe(
            Effect.map((documents) => ({ integrationID: entry.integrationID, documents })),
          ),
        )
      })

      // `integration.use` decides whether an integration may supply anything. Only managed policies can withhold the
      // documents an integration delivers, so a project file can never strip the Console document carrying org policy.
      // A withheld document keeps its policies, so denying an integration never lifts the restrictions it carries.
      const supplies = Effect.fnUntraced(function* (
        lockdown: ReturnType<typeof ManagedPolicy.statements>,
        integrationID: string,
        connection?: Connection.Info,
      ) {
        const stored =
          connection?.type === "credential" ? yield* credentials.get(Credential.ID.make(connection.id)) : undefined
        const resource = ManagedPolicy.integrationResource(
          integrationID,
          stored ? ManagedPolicy.account(stored.value) : undefined,
        )
        return ManagedPolicy.decision(lockdown, "integration.use", resource) !== "deny"
      })

      const loadPreferences = Effect.fn("Config.loadPreferences")(function* (
        plist: AbsolutePath,
        references: Set<string>,
      ) {
        const result = yield* processes
          .run(ChildProcess.make("plutil", ["-convert", "json", "-o", "-", plist], { stdin: "ignore" }), {
            timeout: "10 seconds",
          })
          .pipe(Effect.flatMap(AppProcess.requireSuccess), Effect.option)
        if (Option.isNone(result)) {
          yield* Effect.logWarning("failed to convert managed preferences", { source: plist })
          return []
        }
        references.add(plist)
        const text = yield* ConfigVariable.substitute({
          type: "virtual",
          source: plist,
          dir: path.dirname(plist),
          text: ConfigDiscovery.stripPreferenceMetadata(result.value.stdout.toString()),
          references,
        })
        const info = yield* parseInfo(text, plist)
        return info ? [new Document({ type: "document", path: plist, info })] : []
      })

      const loadDirectory = Effect.fnUntraced(function* (directory: AbsolutePath, references: Set<string>) {
        return [
          ...(yield* Effect.forEach(ConfigDiscovery.names, (file) =>
            loadFile(path.join(directory, file), references),
          ).pipe(Effect.map((configs) => configs.filter((config): config is Document => config !== undefined)))),
          new Directory({
            type: "directory",
            path: directory,
            experimental: directory === globalService.config ? { global: true } : undefined,
          }),
        ]
      })

      const load = Effect.fn("Config.load")(function* (sources: ConfigDiscovery.Sources) {
        const references = new Set<string>()
        const direct = yield* Effect.forEach(sources.direct, (filepath) => loadFile(filepath, references)).pipe(
          Effect.orDie,
          Effect.map((entries) => entries.filter((entry): entry is Document => entry !== undefined)),
        )

        const explicit = sources.explicit
          ? yield* loadFile(sources.explicit, references).pipe(
              Effect.map((config) => (config ? [config] : [])),
              Effect.orDie,
            )
          : []
        const content =
          options?.content !== undefined
            ? yield* ConfigVariable.substitute({
                type: "virtual",
                source: "OPENCODE_CONFIG_CONTENT",
                dir: location.directory,
                text: options.content,
                references,
              }).pipe(
                Effect.flatMap((text) => parseInfo(text, "OPENCODE_CONFIG_CONTENT")),
                Effect.map((info) => (info ? [new Document({ type: "document", info })] : [])),
                Effect.orDie,
              )
            : []

        // Managed settings load last so they override everything, and MDM
        // preferences outrank the system directory as in V1. Policies evaluate
        // in reverse load order, so managed policies split off and load first
        // to keep final file-based authority.
        const managed = [
          ...(sources.system?.present ? yield* loadDirectory(sources.system.path, references).pipe(Effect.orDie) : []),
          ...(sources.preferences ? yield* loadPreferences(sources.preferences, references).pipe(Effect.orDie) : []),
        ]
        const managedPolicies = managed
          .flatMap((entry) =>
            entry.type === "document" && entry.info.policies
              ? [
                  new Document({
                    type: "document",
                    path: entry.path,
                    info: new Info({ policies: entry.info.policies }),
                  }),
                ]
              : [],
          )
          .toReversed()
        const managedSettings = managed.map((entry) =>
          entry.type === "document"
            ? new Document({ ...entry, info: new Info({ ...entry.info, policies: undefined }) })
            : entry,
        )
        // Integration documents load right after managed policies: every remote, user, and project layer overrides
        // their settings, and since policies evaluate earliest-loaded first, only managed policies outrank theirs.
        // Global entries sit below explicit and direct files; project directories rank above them.
        const globalRaw = sources.global ? yield* loadDirectory(sources.global, references).pipe(Effect.orDie) : []
        const hasConnectionModels = globalRaw.some(
          (entry) => entry.type === "document" && entry.info.experimental?.connection_models !== undefined,
        )
        const storedCredentials = hasConnectionModels ? yield* credentials.all() : []
        const active = new Map(storedCredentials.map((credential) => [credential.integrationID, credential.id]))
        const selected = globalRaw.flatMap((entry) =>
          entry.type === "document"
            ? Object.entries(entry.info.experimental?.connection_models ?? {}).flatMap(([id, providers]) => {
                const credential = storedCredentials.find((item) => item.id === id)
                return credential && active.get(credential.integrationID) === id ? Object.entries(providers) : []
              })
            : [],
        )
        const globalSupplementary = globalRaw.map((entry) => {
          if (entry.type !== "document" || !selected.length) return entry
          const list = { ...entry.info.experimental?.model_list }
          const providers = { ...entry.info.providers }
          for (const [id, connection] of selected) {
            list[id] = connection.list
            if (providers[id])
              providers[id] = new ConfigProvider.Info({
                ...providers[id],
                models: connection.models,
                settings:
                  connection.base_url === undefined
                    ? providers[id].settings
                    : { ...providers[id].settings, baseURL: connection.base_url },
              })
          }
          return new Document({
            ...entry,
            info: new Info({
              ...entry.info,
              providers,
              experimental: { ...entry.info.experimental, model_list: list },
            }),
          })
        })
        const projectSupplementary = yield* Effect.forEach(
          sources.project.filter((root) => root.present),
          (root) => loadDirectory(root.path, references),
        ).pipe(
          Effect.orDie,
          Effect.map((entries) => entries.flat()),
        )
        const lockdown = ManagedPolicy.statements(managedPolicies)
        const integrated = yield* Effect.forEach(integrations.values(), (document) =>
          supplies(lockdown, document.integrationID, document.connection).pipe(
            Effect.map((allowed) => ConfigIntegration.result(document, allowed)),
          ),
        )
        const wellknownDocuments = yield* Effect.forEach(yield* loadWellknown(references).pipe(Effect.orDie), (entry) =>
          supplies(lockdown, entry.integrationID).pipe(
            Effect.map((allowed) =>
              allowed
                ? entry.documents
                : entry.documents.map(
                    (document) =>
                      new ConfigIntegration.WellKnownDocument({
                        ...document,
                        info: new Info({ policies: document.info.policies }),
                      }),
                  ),
            ),
          ),
        )
        const below = [
          ...managedPolicies,
          ...integrated.map((result) => result.document),
          ...wellknownDocuments.flat(),
          ...globalSupplementary,
          ...explicit,
        ]
        const project = [...direct, ...projectSupplementary]
        const above = [...content, ...managedSettings]
        // Config can't read the Flag service, which reads Config, so it resolves project_overlay from everything but
        // the overlay itself.
        const overlay = FlagResolve.resolve({ entries: [...below, ...project, ...above], channel: app.channel, overrides })
          .project_overlay.enabled
          ? yield* ConfigDiscovery.overlay(options)
          : undefined
        const effective = overlay ? { ...sources, project: [...sources.project, overlay] } : sources
        const overlayEntries = overlay?.present ? yield* loadDirectory(overlay.path, references).pipe(Effect.orDie) : []
        // Project sources never supply plugins: their plugin fields are dropped and their plugin directories are marked.
        const ignoredPlugins = [...project, ...overlayEntries].flatMap((entry) =>
          entry.type === "document" && entry.info.plugins?.length ? [entry.path] : [],
        )
        if (ignoredPlugins.length)
          yield* Effect.logWarning("ignored plugins in project configuration", { sources: ignoredPlugins })
        const projectScoped = [...project, ...overlayEntries].map((entry) =>
          entry.type === "document"
            ? new Document({ ...entry, info: new Info({ ...entry.info, plugins: undefined }) })
            : new Directory({ ...entry, project: true }),
        )
        return {
          integrationResults: new Map(integrated.map((result) => [result.document.integrationID, result])),
          configs: [...below, ...projectScoped, ...above],
          sources: effective,
          isInput: yield* ConfigWatch.inputs(effective, references),
        }
      })

      const initial = yield* ConfigDiscovery.discover(options)
      let { configs, isInput, sources, integrationResults } = yield* load(initial)
      const updates = yield* PubSub.unbounded<Watcher.Update>()
      const reloads = yield* PubSub.sliding<void>(1)
      // Readiness rescans recover writes made before a watch attached.
      const requestReload = PubSub.publish(reloads, undefined).pipe(Effect.asVoid)
      const watched = yield* FiberMap.make<string>()
      const reconcile = Effect.fn("Config.reconcileWatches")(function* (sources: ConfigDiscovery.Sources) {
        const plan = ConfigWatch.plan(sources)
        for (const key of Array.from(watched, ([key]) => key)) {
          if (!plan.has(key)) yield* FiberMap.remove(watched, key)
        }
        for (const [key, target] of plan) {
          let real = target.path
          const ready = Effect.gen(function* () {
            real = yield* fs.resolve(target.path)
            yield* requestReload
          })
          yield* watcher.subscribe(target, ready).pipe(
            Effect.flatMap(
              Stream.runForEach((update) =>
                Effect.gen(function* () {
                  yield* PubSub.publish(updates, update)
                  if (isInput(update.path)) return yield* requestReload
                  // Native watches can report the canonical path even after the root was deleted.
                  if (real === target.path || !FSUtil.contains(real, update.path)) return
                  if (isInput(path.join(target.path, path.relative(real, update.path)))) yield* requestReload
                }),
              ),
            ),
            FiberMap.run(watched, key, { onlyIfMissing: true, startImmediately: true }),
          )
        }
      })

      const reloadUnlocked = Effect.fn("Config.reload")(function* () {
        const next = yield* load(yield* ConfigDiscovery.discover(options))
        isInput = next.isInput
        integrationResults = next.integrationResults
        yield* reconcile(next.sources)
        const compatibilityChanged =
          !isDeepStrictEqual(sources.claude, next.sources.claude) ||
          !isDeepStrictEqual(sources.agents, next.sources.agents)
        if (isDeepStrictEqual(configs, next.configs) && !compatibilityChanged) return
        sources = next.sources
        configs = next.configs
        yield* Effect.forEach(entryObservers, (refresh) => refresh, { discard: true })
        yield* bus.publish(Event.Updated, {})
      })

      const reload = () => reloadLock.withPermit(reloadUnlocked())

      // Subscribe eagerly so synchronous watch readiness isn't dropped.
      const pendingReloads = yield* PubSub.subscribe(reloads)
      yield* Stream.fromSubscription(pendingReloads).pipe(
        Stream.debounce("100 millis"),
        Stream.runForEach(() =>
          reload().pipe(Effect.catchCause((cause) => Effect.logError("failed to reload config", { cause }))),
        ),
        Effect.forkScoped({ startImmediately: true }),
      )
      yield* bus.subscribe(Credential.Event.Switched).pipe(
        Stream.runForEach(() =>
          reload().pipe(Effect.catchCause((cause) => Effect.logError("failed to reload wellknown config", { cause }))),
        ),
        Effect.forkScoped({ startImmediately: true }),
      )
      const wellknownPolling = yield* FiberHandle.make<void, never>()
      const wellknownLoop = Effect.gen(function* () {
        while (wellknown.snapshot().length > 0) {
          yield* Effect.sleep("10 minutes")
          if (!wellknown.snapshot().length) return
          yield* Effect.gen(function* () {
            const changed = yield* wellknown
              .refresh()
              .pipe(
                Effect.catch((error) =>
                  Effect.logWarning("failed to refresh wellknown manifests", { error }).pipe(Effect.as(false)),
                ),
              )
            if (!changed) yield* reload()
          }).pipe(Effect.catchCause((cause) => Effect.logWarning("failed to refresh wellknown config", { cause })))
        }
      })
      const syncWellknownPoll = Effect.suspend(() =>
        wellknown.snapshot().length > 0
          ? FiberHandle.run(wellknownPolling, wellknownLoop, { onlyIfMissing: true })
          : FiberHandle.clear(wellknownPolling),
      )
      yield* bus.subscribe(WellKnown.Event.Updated).pipe(
        Stream.runForEach(() =>
          reload().pipe(
            Effect.catchCause((cause) => Effect.logError("failed to reload wellknown sources", { cause })),
            Effect.andThen(syncWellknownPoll),
          ),
        ),
        Effect.forkScoped({ startImmediately: true }),
      )
      yield* syncWellknownPoll
      yield* reloadLock.withPermit(reconcile(sources))

      const refresh = reload().pipe(
        Effect.provide(context),
        Effect.catchCause((cause) => Effect.logError("failed to reload config", { cause })),
      )
      writer.readers.add(refresh)
      yield* Effect.addFinalizer(() => Effect.sync(() => writer.readers.delete(refresh)))
      const update = Effect.fn("Config.update")(
        function* (patch: Patch, initializeModels = false) {
          const directory = initial.global ?? AbsolutePath.make(globalService.config)
          const candidates = ConfigDiscovery.names.map((name) => path.join(directory, name))
          const filepath =
            (yield* Effect.filter(candidates, fs.isFile)).at(-1) ?? path.join(directory, "opencode.jsonc")
          const text = (yield* fs.readFileStringSafe(filepath)) ?? "{}\n"
          const storedCredentials = patch.experimental?.model_credential ? yield* credentials.all() : []
          const updated = yield* Effect.try({
            try: () => applyPatch(text, patch, initializeModels, storedCredentials),
            catch: (cause) => new FSUtil.FileSystemError({ method: "config.update", cause }),
          })
          if (updated !== text) yield* fs.writeWithDirs(filepath, updated.endsWith("\n") ? updated : `${updated}\n`)
          yield* Effect.forEach(writer.readers, (read) => read, { discard: true, concurrency: "unbounded" })
        },
        (effect) => writer.lock.withPermit(effect),
      )
      const groupModelSpeeds = Effect.fn("Config.groupModelSpeeds")(
        function* (speeds: readonly { provider: string; id: string; base: string }[]) {
          const directory = initial.global ?? AbsolutePath.make(globalService.config)
          const candidates = ConfigDiscovery.names.map((name) => path.join(directory, name))
          const filepath =
            (yield* Effect.filter(candidates, fs.isFile)).at(-1) ?? path.join(directory, "opencode.jsonc")
          const text = (yield* fs.readFileStringSafe(filepath)) ?? "{}\n"
          const updated = yield* Effect.try({
            try: () => groupSpeeds(text, speeds, configs),
            catch: (cause) => new FSUtil.FileSystemError({ method: "config.groupModelSpeeds", cause }),
          })
          if (updated === text) return
          yield* fs.writeWithDirs(filepath, updated.endsWith("\n") ? updated : `${updated}\n`)
          yield* Effect.forEach(writer.readers, (read) => read, { discard: true, concurrency: "unbounded" })
        },
        (effect) => writer.lock.withPermit(effect),
      )
      const removeCredentialModels = Effect.fn("Config.removeCredentialModels")(
        function* (id: Credential.ID) {
          const directory = initial.global ?? AbsolutePath.make(globalService.config)
          for (const name of ConfigDiscovery.names) {
            const filepath = path.join(directory, name)
            const text = yield* fs.readFileStringSafe(filepath)
            if (text === undefined) continue
            const errors: ParseError[] = []
            const parsed: unknown = parse(text, errors, { allowTrailingComma: true })
            if (errors.length || !isRecord(parsed))
              return yield* new FSUtil.FileSystemError({
                method: "config.removeCredentialModels",
                cause: "Invalid configuration document",
              })
            const experimental = isRecord(parsed.experimental) ? parsed.experimental : {}
            const connections = isRecord(experimental.connection_models) ? experimental.connection_models : {}
            if (!Object.hasOwn(connections, id)) continue
            const updated = editConfigJson(text, ["experimental", "connection_models", id], undefined)
            yield* fs.writeWithDirs(filepath, updated.endsWith("\n") ? updated : `${updated}\n`)
          }
          yield* Effect.forEach(writer.readers, (read) => read, { discard: true, concurrency: "unbounded" })
        },
        (effect) => writer.lock.withPermit(effect),
      )

      return Service.of({
        entries: Effect.fnUntraced(function* () {
          return configs
        }),
        compatibility: () =>
          Effect.all({
            claude: Effect.filter(sources.claude, fs.isDir),
            agents: Effect.filter(sources.agents, fs.isDir),
          }),
        changes: () => Stream.fromPubSub(updates),
        observeEntries: (refresh) =>
          Effect.sync(() => {
            entryObservers.add(refresh)
            return () => entryObservers.delete(refresh)
          }),
        update,
        removeCredentialModels,
        groupModelSpeeds,
        integration: Effect.fn("Config.integration")(
          function* (integrationID, document) {
            if (!isDeepStrictEqual(integrations.get(integrationID), document)) {
              const previous = integrations.get(integrationID)
              integrations.delete(integrationID)
              if (document) integrations.set(integrationID, document)
              const failed = yield* reloadUnlocked().pipe(
                Effect.provide(context),
                Effect.as(false),
                Effect.catchCause((cause) =>
                  Effect.logError("failed to reload integration config", { integrationID, cause }).pipe(
                    Effect.as(true),
                  ),
                ),
              )
              if (failed) {
                integrations.delete(integrationID)
                if (previous) integrations.set(integrationID, previous)
                // Fail closed with a stripped policies-only document so a failed reload never registers denied providers.
                return document ? ConfigIntegration.result(document, false) : { _tag: "Cleared" as const }
              }
            }
            return integrationResults.get(integrationID) ?? { _tag: "Cleared" as const }
          },
          (effect) => reloadLock.withPermit(effect),
        ),
      })
    }),
  )

export function configured(options?: Options) {
  return makeLocationNode({
    service: Service,
    layer: layer(options),
    deps: [
      Watcher.node,
      Bus.node,
      FSUtil.node,
      Global.node,
      Location.node,
      Credential.node,
      WellKnown.node,
      AppProcess.node,
      App.node,
    ],
  })
}

export const node = configured()

function applyPatch(
  text: string,
  patch: Patch,
  initializeModels: boolean,
  credentials: readonly Credential.Info[],
): string {
  if (patch.experimental?.model_credential) {
    return applyConnectionPatch(text, patch, credentials)
  }
  const withShell = patch.shell !== undefined ? editConfigJson(text, ["shell"], patch.shell ?? undefined) : text
  const withTitle =
    patch.agents?.title?.model === undefined ? withShell : applyTitleModelPatch(withShell, patch.agents.title.model)
  const providers = patch.providers === undefined ? withTitle : applyProvidersPatch(withTitle, patch.providers)
  if (!patch.experimental) return providers
  const errors: ParseError[] = []
  const parsed: unknown = parse(providers, errors, { allowTrailingComma: true })
  if (errors.length || !isRecord(parsed)) throw new Error("Invalid configuration document")
  const current = isRecord(parsed.experimental) ? parsed.experimental : {}
  const list = patch.experimental.model_list
  if (initializeModels)
    return current.model_list === undefined
      ? editConfigJson(providers, ["experimental", "model_list"], list)
      : providers
  const entries = isRecord(current.model_list) ? current.model_list : {}
  const selected = Object.entries(list ?? {}).reduce((next, [provider, models]) => {
    const before = entries[provider]
    return Object.entries(models).reduce((text, [id, value]) => {
      if (value === null) {
        const withoutList =
          isRecord(before) && id in before
            ? editConfigJson(text, ["experimental", "model_list", provider, id], undefined)
            : text
        const definition = isRecord(parsed.providers) ? parsed.providers[provider] : undefined
        return isRecord(definition) && isRecord(definition.models) && id in definition.models
          ? editConfigJson(withoutList, ["providers", provider, "models", id], undefined)
          : withoutList
      }
      const previous = isRecord(before) ? before[id] : undefined
      const entry =
        value.parameters === undefined && isRecord(previous) ? { ...previous, visible: value.visible } : value
      return editConfigJson(text, ["experimental", "model_list", provider, id], entry)
    }, next)
  }, providers)
  const parameterized = Object.entries(patch.experimental.model_parameters ?? {}).reduce(
    (next, [id, parameters]) => {
      if (parameters === null && (!isRecord(current.model_parameters) || !Object.hasOwn(current.model_parameters, id)))
        return next
      return editConfigJson(next, ["experimental", "model_parameters", id], parameters ?? undefined)
    },
    selected,
  )
  return patch.experimental.no_project === undefined
    ? parameterized
    : applyNoProjectPatch(parameterized, current.no_project, patch.experimental.no_project.directory)
}

// Conversations already in a replaced root stay listed with no project, so the root is remembered.
function applyNoProjectPatch(text: string, current: unknown, directory: string | null) {
  const before = isRecord(current) ? current : {}
  const previous = [
    ...new Set(
      [...(Array.isArray(before.previous) ? before.previous : []), before.directory].filter(
        (item): item is string => typeof item === "string" && item !== directory,
      ),
    ),
  ]
  return editConfigJson(text, ["experimental", "no_project"], {
    directory: directory ?? undefined,
    previous: previous.length ? previous : undefined,
  })
}

/** Resolve an explicitly selected credential without borrowing the active connection's endpoint. */
export function credentialBaseURL(
  entries: readonly Entry[],
  providerID: string,
  credentialID: string,
):
  | { type: "scoped"; baseURL: string | undefined }
  | { type: "legacy"; baseURL: string | undefined }
  | { type: "unavailable" } {
  const root = entries.find((entry) => entry.type === "directory" && entry.experimental?.global)
  if (!root || root.type !== "directory") return { type: "unavailable" }
  const documents = entries.filter(
    (entry): entry is Document => entry.type === "document" && !!entry.path && path.dirname(entry.path) === root.path,
  )
  const scoped = documents.flatMap((document) =>
    Object.entries(document.info.experimental?.connection_models ?? {}).flatMap(([id, providers]) =>
      providers[providerID] ? [{ id, value: providers[providerID] }] : [],
    ),
  )
  const target = scoped.findLast((entry) => entry.id === credentialID)
  if (target) return { type: "scoped", baseURL: target.value.base_url }
  if (scoped.length) return { type: "unavailable" }
  const provider = documents.findLast((document) => document.info.providers?.[providerID])?.info.providers?.[providerID]
  const baseURL = provider?.settings?.baseURL
  return { type: "legacy", baseURL: typeof baseURL === "string" ? baseURL : undefined }
}

function applyConnectionPatch(text: string, patch: Patch, credentials: readonly Credential.Info[]): string {
  const credential = credentials.find((item) => item.id === patch.experimental?.model_credential)
  if (!credential) throw new Error("Unknown model credential")
  const errors: ParseError[] = []
  const parsed: unknown = parse(text, errors, { allowTrailingComma: true })
  if (errors.length || !isRecord(parsed)) throw new Error("Invalid configuration document")
  const experimental = isRecord(parsed.experimental) ? parsed.experimental : {}
  const legacyLists = isRecord(experimental.model_list) ? experimental.model_list : {}
  const legacyProviders = isRecord(parsed.providers) ? parsed.providers : {}
  const stored = isRecord(experimental.connection_models) ? experimental.connection_models : {}
  const ids = new Set([...Object.keys(patch.experimental?.model_list ?? {}), ...Object.keys(patch.providers ?? {})])
  let result = text
  for (const provider of ids) {
    const oldProvider = isRecord(legacyProviders[provider]) ? legacyProviders[provider] : {}
    const oldList = isRecord(legacyLists[provider]) ? legacyLists[provider] : {}
    const oldModels = isRecord(oldProvider.models) ? oldProvider.models : {}
    const oldSettings = isRecord(oldProvider.settings) ? oldProvider.settings : {}
    const oldBase = typeof oldSettings.baseURL === "string" ? oldSettings.baseURL : undefined
    for (const sibling of credentials.filter((item) => item.integrationID === credential.integrationID)) {
      const candidate = stored[sibling.id]
      const byProvider = isRecord(candidate) ? candidate : {}
      if (isRecord(byProvider[provider])) continue
      result = editConfigJson(result, ["experimental", "connection_models", sibling.id, provider], {
        list: oldList,
        models: oldModels,
        base_url: oldBase,
      })
    }
    const candidate = stored[credential.id]
    const byProvider = isRecord(candidate) ? candidate : {}
    const entry = byProvider[provider]
    const previous = isRecord(entry) ? entry : {}
    const reset = patch.experimental?.model_reset === true
    const list = reset ? {} : { ...(isRecord(previous.list) ? previous.list : oldList) }
    const providerPatch = patch.providers?.[provider]
    const encodedProvider = providerPatch ? Schema.encodeSync(ConfigProvider.Info)(providerPatch) : undefined
    const models =
      encodedProvider?.models !== undefined
        ? { ...encodedProvider.models }
        : reset
          ? {}
          : { ...(isRecord(previous.models) ? previous.models : oldModels) }
    for (const [id, value] of Object.entries(patch.experimental?.model_list?.[provider] ?? {})) {
      if (value === null) {
        delete list[id]
        delete models[id]
        continue
      }
      const before = list[id]
      list[id] = value.parameters === undefined && isRecord(before) ? { ...before, visible: value.visible } : value
    }
    result = editConfigJson(result, ["experimental", "connection_models", credential.id, provider], {
      list,
      models,
      base_url:
        patch.experimental?.model_base_url ?? encodedProvider?.settings?.baseURL ?? previous.base_url ?? oldBase,
    })
    if (providerPatch !== undefined) {
      if (providerPatch === null) result = applyProvidersPatch(result, { [provider]: null })
      else {
        result = editConfigJson(result, ["providers", provider], {
          ...encodedProvider,
          models: oldModels,
          settings: { ...encodedProvider?.settings, baseURL: oldBase },
        })
      }
    }
  }
  const rest = {
    ...patch,
    providers: undefined,
    experimental: { model_parameters: patch.experimental?.model_parameters },
  }
  return applyPatch(result, rest, false, credentials)
}

function groupSpeeds(
  text: string,
  speeds: readonly { provider: string; id: string; base: string }[],
  entries: readonly Entry[],
) {
  const errors: ParseError[] = []
  const parsed: unknown = parse(text, errors, { allowTrailingComma: true })
  if (errors.length || !isRecord(parsed)) throw new Error("Invalid configuration document")
  const experimental = parsed.experimental
  if (!isRecord(experimental) || !isRecord(experimental.model_list)) return text
  const list = experimental.model_list
  const effective = modelList(entries)
  const root = entries.find((entry) => entry.type === "directory" && entry.experimental?.global)
  const bases = new Set<string>()
  return speeds.reduce((current, speed) => {
    const provider = list[speed.provider]
    if (!isRecord(provider)) return current
    const entry = provider[speed.id]
    if (!isRecord(entry) || entry.parameters !== undefined || typeof entry.visible !== "boolean") return current
    const copies = entries.filter(
      (item) =>
        item.type === "document" &&
        item.path &&
        root?.type === "directory" &&
        path.dirname(item.path) === root.path &&
        item.info.experimental?.model_list?.[speed.provider]?.[speed.id] !== undefined,
    )
    if (copies.length !== 1) return current
    // Do not remove an entry shadowed by another global document.
    if (!isDeepStrictEqual(effective?.[speed.provider]?.[speed.id], entry)) return current
    const key = JSON.stringify([speed.provider, speed.base])
    const base = effective?.[speed.provider]?.[speed.base] ?? (bases.has(key) ? entry : undefined)
    const withBase = base
      ? current
      : editConfigJson(current, ["experimental", "model_list", speed.provider, speed.base], entry)
    bases.add(key)
    return editConfigJson(withBase, ["experimental", "model_list", speed.provider, speed.id], undefined)
  }, text)
}

function applyProvidersPatch(text: string, providers: NonNullable<Patch["providers"]>) {
  const written = Object.entries(providers).reduce((current, [id, info]) => {
    if (info !== null) return editConfigJson(current, ["providers", id], Schema.encodeSync(ConfigProvider.Info)(info))
    // jsonc-parser throws when asked to delete from a parent that does not exist, so absent entries stay untouched.
    const parsed: unknown = parse(current, [], { allowTrailingComma: true })
    if (!isRecord(parsed) || !isRecord(parsed.providers) || !(id in parsed.providers)) return current
    return editConfigJson(current, ["providers", id], undefined)
  }, text)
  const parsed: unknown = parse(written, [], { allowTrailingComma: true })
  if (!isRecord(parsed) || !isRecord(parsed.providers) || Object.keys(parsed.providers).length > 0) return written
  return editConfigJson(written, ["providers"], undefined)
}

function applyTitleModelPatch(text: string, model: string | null) {
  if (model !== null) return editConfigJson(text, ["agents", "title", "model"], model)
  const parsed: unknown = parse(text, [], { allowTrailingComma: true })
  if (!isRecord(parsed)) return text
  const nativeTitle = isRecord(parsed.agents) && isRecord(parsed.agents.title) ? parsed.agents.title : undefined
  const withoutModel =
    nativeTitle && "model" in nativeTitle ? editConfigJson(text, ["agents", "title", "model"], undefined) : text
  // Keep an explicit empty native `agents.title` when legacy V1 keys exist so ConfigNormalize clears
  // the title model without deleting `small_model` or `agent.title.model` for V1 installs.
  if (hasLegacyTitleModel(parsed))
    return nativeTitle ? withoutModel : editConfigJson(withoutModel, ["agents", "title"], {})
  return nativeTitle ? pruneEmptyObjectPath(withoutModel, ["agents", "title"]) : withoutModel
}

function hasLegacyTitleModel(parsed: Record<string, unknown>) {
  if (typeof parsed.small_model === "string") return true
  return isRecord(parsed.agent) && isRecord(parsed.agent.title) && parsed.agent.title.model !== undefined
}

function pruneEmptyObjectPath(text: string, [rootKey, childKey]: readonly [string, string]) {
  const parsed: unknown = parse(text, [], { allowTrailingComma: true })
  if (!isRecord(parsed)) return text
  const root = parsed[rootKey]
  if (!isRecord(root)) return text
  const child = root[childKey]
  const emptyChild = isRecord(child) && Object.keys(child).length === 0
  const withoutChild = emptyChild ? editConfigJson(text, [rootKey, childKey], undefined) : text
  const remaining = Object.keys(root).filter((key) => key !== childKey || !emptyChild)
  return remaining.length === 0 ? editConfigJson(withoutChild, [rootKey], undefined) : withoutChild
}

function editConfigJson(text: string, jsonPath: string[], value: unknown) {
  return applyEdits(text, modify(text, jsonPath, value, { formattingOptions: { tabSize: 2, insertSpaces: true } }))
}
