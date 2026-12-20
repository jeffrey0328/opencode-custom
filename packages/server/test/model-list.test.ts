import path from "node:path"
import { expect } from "bun:test"
import { Context, Effect } from "effect"
import { OpenCode } from "@opencode/client"
import { Database } from "@opencode/core/database/database"
import { LocationServiceMap } from "@opencode/core/location-service-map"
import { Model } from "@opencode/core/model"
import { ModelResolver } from "@opencode/core/model-resolver"
import { Provider } from "@opencode/core/provider"
import { Location } from "@opencode/schema/location"
import { AbsolutePath } from "@opencode/schema/schema"
import { Global } from "@opencode/util/global"
import { tempGlobalLayer } from "../../core/test/fixture/global"
import { tmpdirScoped } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { serveRoutes } from "./fixture/routes"

it.live("isolates model lists and parameters between credentials, including an empty list", () =>
  Effect.gen(function* () {
    const tmp = yield* tmpdirScoped("model-list-credentials-")
    const server = yield* serveRoutes(
      { database: { path: path.join(tmp.path, "history.db") }, fs: { filewatcher: false }, models: { fetch: false } },
      [Global.node.replace(tempGlobalLayer)],
    )
    const client = OpenCode.make({
      baseUrl: "http://opencode.local",
      fetch: Object.assign(
        (input: string | URL | Request, init?: RequestInit) => server.handler(new Request(input, init)),
        { preconnect: fetch.preconnect },
      ),
    })
    const location = { directory: tmp.path }
    yield* Effect.promise(() =>
      client.experimental.config.update({
        providers: {
          local: {
            package: "@ai-sdk/openai-compatible",
            settings: { apiKey: "test-only", baseURL: "http://127.0.0.1:1/a" },
            models: { shared: {}, original: {}, added: {} },
          },
        },
      }),
    )
    yield* server.pluginsLoaded(tmp.path)
    const first = yield* Effect.promise(() =>
      client.credential.create({ integrationID: "local", label: "First", value: { type: "key", key: "first" } }),
    )
    const list = () =>
      Effect.promise(async () => {
        const entries = await client.config.get({ location })
        const doc = entries.find((entry) => entry.type === "document" && entry.info.providers?.local)
        if (!doc || doc.type !== "document") throw new Error("Missing global provider document")
        expect(doc.info.providers?.local).toBeDefined()
        return doc.info.experimental?.model_list?.local
      })
    const baseURL = () =>
      Effect.promise(async () => {
        const entries = await client.config.get({ location })
        const doc = entries.find((entry) => entry.type === "document" && entry.info.providers?.local)
        if (!doc || doc.type !== "document") throw new Error("Missing global provider document")
        return doc.info.providers?.local.settings?.baseURL
      })
    const catalog = () =>
      Effect.promise(async () =>
        (await client.model.list({ location })).data.filter((model) => model.providerID === "local"),
      )
    yield* Effect.promise(() =>
      client.experimental.config.update({
        experimental: {
          model_list: {
            local: { shared: { visible: true, parameters: { context: 10000 } }, original: { visible: false } },
          },
        },
      }),
    )
    expect(yield* baseURL()).toBe("http://127.0.0.1:1/a")
    expect(yield* list()).toEqual({
      shared: { visible: true, parameters: { context: 10000 } },
      original: { visible: false },
    })
    const second = yield* Effect.promise(() =>
      client.credential.create({ integrationID: "local", label: "Second", value: { type: "key", key: "second" } }),
    )
    yield* Effect.promise(() =>
      client.experimental.config.update({
        experimental: {
          model_credential: second.id,
          model_reset: true,
          model_base_url: "http://127.0.0.1:1/b",
          model_list: {
            local: {
              shared: { visible: true, parameters: { context: 20000 } },
              added: { visible: true, parameters: {} },
            },
          },
        },
      }),
    )
    expect(yield* baseURL()).toBe("http://127.0.0.1:1/b")
    expect(yield* list()).toEqual({
      shared: { visible: true, parameters: { context: 20000 } },
      added: { visible: true, parameters: {} },
    })
    expect((yield* catalog()).find((model) => model.id === "shared")?.limit.context).toBe(20000)
    yield* Effect.promise(() =>
      client.experimental.config.update({
        experimental: { model_credential: second.id, model_list: { local: { shared: { visible: false } } } },
      }),
    )
    expect(yield* list()).toEqual({
      shared: { visible: false, parameters: { context: 20000 } },
      added: { visible: true, parameters: {} },
    })
    expect((yield* catalog()).map((model) => model.id)).toEqual(["added"])
    yield* Effect.promise(() =>
      client.experimental.config.update({
        experimental: { model_credential: second.id, model_list: { local: { shared: null, added: null } } },
      }),
    )
    expect(yield* list()).toEqual({})
    expect(yield* catalog()).toEqual([])
    yield* Effect.promise(() => client.credential.activate({ credentialID: first.id }))
    expect(yield* baseURL()).toBe("http://127.0.0.1:1/a")
    expect(yield* list()).toEqual({
      shared: { visible: true, parameters: { context: 10000 } },
      original: { visible: false },
    })
    const original = yield* catalog()
    expect(original.map((model) => model.id).sort()).toEqual(["shared"])
    expect(original.find((model) => model.id === "shared")?.limit.context).toBe(10000)
    yield* Effect.promise(() => client.credential.activate({ credentialID: second.id }))
    expect(yield* baseURL()).toBe("http://127.0.0.1:1/b")
    expect(yield* list()).toEqual({})
    expect(yield* catalog()).toEqual([])
    yield* Effect.promise(() =>
      client.experimental.config.update({
        experimental: {
          model_credential: second.id,
          model_list: { local: { shared: { visible: true, parameters: { context: 30000 } } } },
        },
      }),
    )
    expect(yield* list()).toEqual({ shared: { visible: true, parameters: { context: 30000 } } })
    expect((yield* catalog()).find((model) => model.id === "shared")?.limit.context).toBe(30000)
    yield* Effect.promise(() => client.credential.activate({ credentialID: first.id }))
    expect(yield* baseURL()).toBe("http://127.0.0.1:1/a")
    expect(yield* list()).toEqual({
      shared: { visible: true, parameters: { context: 10000 } },
      original: { visible: false },
    })
    expect((yield* catalog()).find((model) => model.id === "shared")?.limit.context).toBe(10000)
  }),
  20_000,
)

it.live("shares used models, manual additions and hidden selections without removing provider definitions", () =>
  Effect.gen(function* () {
    const tmp = yield* tmpdirScoped("model-list-")
    yield* Effect.promise(() =>
      Bun.write(
        path.join(tmp.path, "opencode.json"),
        JSON.stringify({ experimental: { model_list: { local: { selected: { visible: true } } } } }),
      ),
    )
    const server = yield* serveRoutes(
      {
        database: { path: path.join(tmp.path, "history.db") },
        fs: { filewatcher: false },
        models: { fetch: false },
      },
      [Global.node.replace(tempGlobalLayer)],
    )
    const client = () =>
      OpenCode.make({
        baseUrl: "http://opencode.local",
        fetch: Object.assign(
          (input: string | URL | Request, init?: RequestInit) => server.handler(new Request(input, init)),
          { preconnect: fetch.preconnect },
        ),
      })
    const first = client()
    const other = client()
    const location = { directory: tmp.path }
    yield* Effect.promise(() =>
      first.experimental.config.update({
        providers: {
          local: {
            package: "@ai-sdk/openai-compatible",
            settings: { apiKey: "test-only", baseURL: "http://127.0.0.1:1/v1" },
            models: {
              used: {},
              unused: {},
              selected: {},
              base: {},
              "base-fast": {},
              "missing-fast": {},
              "manual-fast": {},
            },
          },
        },
      }),
    )
    yield* server.pluginsLoaded(tmp.path)
    const locations = Context.get(server.context, LocationServiceMap.Service)
    const ref = Location.Ref.make({ directory: AbsolutePath.make(tmp.path) })
    const models = yield* Model.Service.pipe(Effect.provide(locations.get(ref)))
    yield* models.transform((editor) => {
      editor.update(Provider.ID.make("local"), Model.ID.make("base-fast"), (model) => {
        model.experimental = { speed: { base: Model.ID.make("base"), id: "fast", faster: true } }
      })
      editor.update(Provider.ID.make("local"), Model.ID.make("missing-fast"), (model) => {
        model.experimental = { speed: { base: Model.ID.make("missing"), id: "fast", faster: true } }
      })
    })
    const session = yield* Effect.promise(() => first.session.create({ location }))
    const db = Context.get(server.context, Database.Service).db
    yield* db.run(`INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data) VALUES
      ('msg_damaged', '${session.id}', 'assistant', 100, 1, 1, 'truncated'),
      ('msg_used', '${session.id}', 'assistant', 101, 1, 1, '{"model":{"providerID":"local","id":"used"},"finish":"stop"}'),
      ('msg_unused', '${session.id}', 'assistant', 102, 2, 2, '{"model":{"providerID":"local","id":"unused"},"error":{}}'),
      ('msg_selected', '${session.id}', 'model-switched', 103, 3, 3, '{"model":{"providerID":"local","id":"selected"}}'),
      ('msg_fast', '${session.id}', 'assistant', 104, 4, 4, '{"model":{"providerID":"local","id":"base-fast"},"finish":"stop"}'),
      ('msg_missing', '${session.id}', 'assistant', 105, 5, 5, '{"model":{"providerID":"local","id":"missing-fast"},"finish":"stop"}'),
      ('msg_manual', '${session.id}', 'assistant', 106, 6, 6, '{"model":{"providerID":"local","id":"manual-fast"},"finish":"stop"}'),
      ('msg_cold', '${session.id}', 'assistant', 107, 7, 7, '{"model":{"providerID":"local","id":"cold-fast"},"finish":"stop"}')`)
    const catalog = () => Effect.promise(async () => (await other.model.list({ location })).data)
    const initial = yield* catalog()
    expect(
      initial
        .filter((item) => item.providerID === "local")
        .map((item) => item.id)
        .sort(),
    ).toEqual(["base", "base-fast", "manual-fast", "used"])
    const initialized = yield* Effect.promise(() => other.config.get({ location }))
    const global = initialized.find((entry) => entry.type === "document" && entry.info.experimental?.model_list)
    if (!global || global.type !== "document") throw new Error("Missing initialized model list")
    expect(global.info.experimental?.model_list?.local).toEqual({
      used: { visible: true },
      base: { visible: true },
      "missing-fast": { visible: true },
      "manual-fast": { visible: true },
      "cold-fast": { visible: true },
    })
    yield* Effect.promise(() =>
      first.experimental.config.update({ experimental: { model_list: { local: { base: { visible: false } } } } }),
    )
    expect((yield* catalog()).some((model) => model.providerID === "local" && model.id.startsWith("base"))).toBeFalse()
    yield* Effect.promise(() =>
      first.experimental.config.update({ experimental: { model_list: { local: { base: { visible: true } } } } }),
    )
    expect(initial.every((item) => item.experimental?.listed)).toBeTrue()
    expect(
      initial.some((item) => item.providerID === "opencode" && !item.cost.some((tier) => tier.input > 0)),
    ).toBeTrue()
    const free = initial.find((item) => item.providerID === "opencode" && !item.cost.some((tier) => tier.input > 0))
    if (!free) throw new Error("Missing OpenCode free model")
    yield* Effect.promise(() =>
      first.experimental.config.update({
        experimental: { model_list: { opencode: { [free.id]: { visible: false } } } },
      }),
    )
    expect((yield* catalog()).some((item) => item.providerID === "opencode" && item.id === free.id)).toBeTrue()
    const freeEntries = yield* Effect.promise(() => other.config.get({ location }))
    expect(
      freeEntries.some(
        (entry) =>
          entry.type === "document" && entry.info.experimental?.model_list?.opencode?.[free.id]?.visible === false,
      ),
    ).toBeTrue()
    const parameters = { context: 123456, output: 4321, input: ["text"], levels: ["low", "high"] }
    yield* Effect.promise(() =>
      first.experimental.config.update({
        experimental: {
          model_list: { local: { used: { visible: false }, manual: { visible: true, parameters } } },
          model_parameters: { manual: parameters },
        },
      }),
    )
    const current = (yield* catalog()).filter((item) => item.providerID === "local")
    expect(current.map((model) => model.id).sort()).toEqual(["base", "base-fast", "manual", "manual-fast"])
    const manual = current.find((model) => model.id === "manual")
    expect(manual?.limit).toMatchObject({ context: 123456, output: 4321 })
    expect(manual?.capabilities.input).toEqual(["text"])
    expect(manual?.variants.map((variant) => variant.id)).toEqual(["low", "high"])
    const resolver = yield* ModelResolver.Service.pipe(Effect.provide(locations.get(ref)))
    expect(
      (yield* resolver.resolve(Model.Ref.make({ providerID: Provider.ID.opencode, id: Model.ID.make(free.id) })))?.ref
        .id,
    ).toBe(Model.ID.make(free.id))
    const resolve = (id: string) =>
      resolver.resolve(Model.Ref.make({ providerID: Provider.ID.make("local"), id: Model.ID.make(id) }))
    expect((yield* resolve("manual"))?.limit).toMatchObject({ context: 123456, output: 4321 })
    expect((yield* resolve("used"))?.ref.id).toBe(Model.ID.make("used"))
    yield* Effect.promise(() =>
      first.experimental.config.update({
        experimental: { model_list: { local: { manual: { visible: false } } }, model_parameters: { manual: null } },
      }),
    )
    const saved = yield* Effect.promise(() => other.config.get({ location }))
    const doc = saved.find((entry) => entry.type === "document" && entry.info.providers?.local)
    if (!doc || doc.type !== "document") throw new Error("Missing global document")
    expect(doc.info.providers?.local.models).toEqual({
      used: {},
      unused: {},
      selected: {},
      base: {},
      "base-fast": {},
      "missing-fast": {},
      "manual-fast": {},
    })
    expect(doc.info.experimental?.model_list?.local).toEqual({
      used: { visible: false },
      base: { visible: true },
      "missing-fast": { visible: true },
      "manual-fast": { visible: true },
      "cold-fast": { visible: true },
      manual: { visible: false, parameters },
    })
    expect(doc.info.experimental?.model_parameters).toEqual({})
    expect((yield* catalog()).some((item) => item.providerID === "local" && item.id === "manual")).toBeFalse()
    yield* Effect.promise(() =>
      Promise.all([
        first.experimental.config.update({ experimental: { model_list: { local: { manual: { visible: true } } } } }),
        other.experimental.config.update({ experimental: { model_parameters: { restored: { context: 65536 } } } }),
      ]),
    )
    const restored = (yield* catalog()).filter((item) => item.providerID === "local")
    expect(restored.map((model) => model.id).sort()).toEqual(["base", "base-fast", "manual", "manual-fast"])
    expect(restored.find((model) => model.id === "manual")?.limit).toMatchObject({ context: 123456, output: 4321 })
    const entries = yield* Effect.promise(() => first.config.get({ location }))
    expect(
      entries.some(
        (entry) => entry.type === "document" && entry.info.experimental?.model_parameters?.restored?.context === 65536,
      ),
    ).toBeTrue()
  }),
)

it.live("groups history after the catalog loads without overwriting user choices", () =>
  Effect.gen(function* () {
    const tmp = yield* tmpdirScoped("model-speed-cold-")
    const server = yield* serveRoutes(
      { database: { path: path.join(tmp.path, "history.db") }, fs: { filewatcher: false }, models: { fetch: false } },
      [Global.node.replace(tempGlobalLayer)],
    )
    const client = OpenCode.make({
      baseUrl: "http://opencode.local",
      fetch: Object.assign(
        (input: string | URL | Request, init?: RequestInit) => server.handler(new Request(input, init)),
        { preconnect: fetch.preconnect },
      ),
    })
    const location = { directory: tmp.path }
    const session = yield* Effect.promise(() => client.session.create({ location }))
    const db = Context.get(server.context, Database.Service).db
    yield* db.run(`INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data) VALUES
      ('msg_fast_cold', '${session.id}', 'assistant', 101, 1, 1, '{"model":{"providerID":"local","id":"base-fast"},"finish":"stop"}'),
      ('msg_next_cold', '${session.id}', 'assistant', 102, 1, 1, '{"model":{"providerID":"local","id":"next-fast"},"finish":"stop"}'),
      ('msg_other_cold', '${session.id}', 'assistant', 103, 1, 1, '{"model":{"providerID":"local","id":"other-fast"},"finish":"stop"}')`)
    const catalog = () => Effect.promise(async () => (await client.model.list({ location })).data)
    const list = () =>
      Effect.promise(async () => {
        const entries = await client.config.get({ location })
        const doc = entries.find((entry) => entry.type === "document" && entry.info.experimental?.model_list)
        return doc?.type === "document" ? doc.info.experimental?.model_list?.local : undefined
      })
    yield* catalog()
    expect(yield* list()).toEqual({
      "base-fast": { visible: true },
      "next-fast": { visible: true },
      "other-fast": { visible: true },
    })
    yield* Effect.promise(() =>
      client.experimental.config.update({
        providers: {
          local: {
            package: "@ai-sdk/openai-compatible",
            settings: { apiKey: "test-only", baseURL: "http://127.0.0.1:1/v1" },
            models: { base: {}, "base-fast": {}, next: {}, "next-fast": {}, other: {}, "other-fast": {} },
          },
        },
        experimental: {
          model_list: {
            local: {
              base: { visible: false },
              "other-fast": { visible: true, parameters: { context: 12345 } },
            },
          },
        },
      }),
    )
    yield* server.pluginsLoaded(tmp.path)
    const locations = Context.get(server.context, LocationServiceMap.Service)
    const ref = Location.Ref.make({ directory: AbsolutePath.make(tmp.path) })
    const models = yield* Model.Service.pipe(Effect.provide(locations.get(ref)))
    yield* models.transform((editor) => {
      for (const base of ["base", "next", "other"]) {
        editor.update(Provider.ID.make("local"), Model.ID.make(`${base}-fast`), (model) => {
          model.experimental = { speed: { base: Model.ID.make(base), id: "fast", faster: true } }
        })
      }
    })
    expect((yield* catalog()).some((model) => model.providerID === "local" && model.id.startsWith("base"))).toBeFalse()
    expect(yield* list()).toEqual({
      base: { visible: false },
      next: { visible: true },
      "other-fast": { visible: true, parameters: { context: 12345 } },
    })
    yield* Effect.promise(() =>
      client.experimental.config.update({ experimental: { model_list: { local: { base: { visible: true } } } } }),
    )
    expect(
      (yield* catalog())
        .filter((model) => model.providerID === "local" && model.id.startsWith("base"))
        .map((model) => model.id)
        .sort(),
    ).toEqual(["base", "base-fast"])
    expect(yield* list()).toEqual({
      base: { visible: true },
      next: { visible: true },
      "other-fast": { visible: true, parameters: { context: 12345 } },
    })
  }),
)

it.live("lists every model of a provider the library never touched", () =>
  Effect.gen(function* () {
    const tmp = yield* tmpdirScoped("model-list-untouched-")
    const server = yield* serveRoutes(
      { database: { path: path.join(tmp.path, "history.db") }, fs: { filewatcher: false }, models: { fetch: false } },
      [Global.node.replace(tempGlobalLayer)],
    )
    const client = OpenCode.make({
      baseUrl: "http://opencode.local",
      fetch: Object.assign(
        (input: string | URL | Request, init?: RequestInit) => server.handler(new Request(input, init)),
        { preconnect: fetch.preconnect },
      ),
    })
    const location = { directory: tmp.path }
    yield* Effect.promise(() =>
      client.experimental.config.update({
        providers: {
          curated: {
            package: "@ai-sdk/openai-compatible",
            settings: { apiKey: "test-only", baseURL: "http://127.0.0.1:1/curated" },
            models: { kept: {}, dropped: {} },
          },
          untouched: {
            package: "@ai-sdk/openai-compatible",
            settings: { apiKey: "test-only", baseURL: "http://127.0.0.1:1/untouched" },
            models: { first: {}, second: {} },
          },
        },
        experimental: { model_list: { curated: { kept: { visible: true } } } },
      }),
    )
    yield* server.pluginsLoaded(tmp.path)
    const listed = (yield* Effect.promise(() => client.model.list({ location }))).data
    expect(
      listed
        .filter((model) => model.providerID === "curated")
        .map((model) => model.id)
        .sort(),
    ).toEqual(["kept"])
    expect(
      listed
        .filter((model) => model.providerID === "untouched")
        .map((model) => model.id)
        .sort(),
    ).toEqual(["first", "second"])
  }),
  20_000,
)
