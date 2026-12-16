import path from "node:path"
import { expect } from "bun:test"
import { Context, Effect } from "effect"
import { OpenCode } from "@opencode/client"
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

it.live("edits an inactive key and removes only its connection models", () =>
  Effect.gen(function* () {
    const tmp = yield* tmpdirScoped("credential-edit-")
    const server = yield* serveRoutes(
      { database: { path: path.join(tmp.path, "history.db") }, fs: { filewatcher: false }, models: { fetch: false } },
      [Global.node.replace(tempGlobalLayer)],
    )
    const client = OpenCode.make({
      baseUrl: "http://opencode.local",
      fetch: Object.assign(
        (input: string | URL | Request, init?: RequestInit) => server.handler(new Request(input, init)),
        {
          preconnect: fetch.preconnect,
        },
      ),
    })
    const location = { directory: tmp.path }
    yield* Effect.promise(() =>
      client.experimental.config.update({
        providers: { local: { package: "@ai-sdk/openai-compatible", settings: { baseURL: "http://localhost/a" } } },
      }),
    )
    yield* server.pluginsLoaded(tmp.path)
    const a = yield* Effect.promise(() =>
      client.credential.create({ integrationID: "local", label: "A", value: { type: "key", key: "first" } }),
    )
    yield* Effect.promise(() =>
      client.experimental.config.update({
        experimental: {
          model_credential: a.id,
          model_reset: true,
          model_base_url: "http://localhost/a",
          model_list: { local: { shared: { visible: true, parameters: { context: 10000 } } } },
        },
      }),
    )
    const b = yield* Effect.promise(() =>
      client.credential.create({ integrationID: "local", label: "B", value: { type: "key", key: "second" } }),
    )
    yield* Effect.promise(() =>
      client.experimental.config.update({
        experimental: {
          model_credential: b.id,
          model_reset: true,
          model_base_url: "http://localhost/b",
          model_list: { local: { shared: { visible: true, parameters: { context: 20000 } } } },
        },
      }),
    )
    yield* Effect.promise(() => client.credential.activate({ credentialID: a.id }))
    const invalid = yield* Effect.promise(() =>
      server.fetch(`http://opencode.local/api/credential/${b.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ experimental: { key: "   " } }),
      }),
    )
    expect(invalid.status).toBe(400)
    yield* Effect.promise(() =>
      client.credential.update({
        credentialID: b.id,
        experimental: { key: "replacement", baseURL: "http://localhost/edited" },
      }),
    )
    yield* Effect.promise(() => client.credential.activate({ credentialID: b.id }))
    const discovery = yield* Effect.promise(() =>
      server.fetch(
        `http://opencode.local/api/experimental/model/discover?location%5Bdirectory%5D=${encodeURIComponent(tmp.path)}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ providerID: "local", credentialID: b.id }),
        },
      ),
    )
    expect(discovery.status).toBe(400)
    expect((yield* Effect.promise(() => discovery.json())).field).toBe("configuration")
    const locations = Context.get(server.context, LocationServiceMap.Service)
    const ref = Location.Ref.make({ directory: AbsolutePath.make(tmp.path) })
    const resolver = yield* ModelResolver.Service.pipe(Effect.provide(locations.get(ref)))
    const blocked = yield* resolver
      .resolve(Model.Ref.make({ providerID: Provider.ID.make("local"), id: Model.ID.make("shared") }))
      .pipe(Effect.flip)
    expect(blocked._tag).toBe("SessionRunnerModel.ModelConfigurationError")
    yield* Effect.promise(() => client.credential.activate({ credentialID: a.id }))
    yield* Effect.promise(() =>
      client.experimental.config.update({
        experimental: {
          model_credential: b.id,
          model_base_url: "http://localhost/edited",
          model_list: { local: { shared: { visible: true, parameters: { context: 30000 } } } },
        },
      }),
    )
    const credentials = yield* Effect.promise(() => client.credential.list())
    expect(credentials.find((item) => item.id === a.id)?.active).toBeTrue()
    expect(credentials.find((item) => item.id === b.id)?.value).toEqual({
      type: "key",
      key: "replacement",
      metadata: { modelBaseURL: "http://localhost/edited" },
    })
    const document = () =>
      Effect.promise(async () => {
        const entries = await client.config.get({ location })
        const entry = entries.find((item) => item.type === "document" && item.info.providers?.local)
        if (!entry || entry.type !== "document") throw new Error("Missing provider config")
        return entry.info
      })
    expect((yield* document()).providers?.local.settings?.baseURL).toBe("http://localhost/a")
    yield* Effect.promise(() => client.credential.activate({ credentialID: b.id }))
    expect((yield* document()).providers?.local.settings?.baseURL).toBe("http://localhost/edited")
    expect((yield* document()).experimental?.model_list?.local.shared.parameters?.context).toBe(30000)
    expect(
      (yield* resolver.resolve(Model.Ref.make({ providerID: Provider.ID.make("local"), id: Model.ID.make("shared") })))
        ?.limit.context,
    ).toBe(30000)
    yield* Effect.promise(() => client.credential.remove({ credentialID: b.id }))
    const afterB = yield* document()
    expect(afterB.providers?.local.settings?.baseURL).toBe("http://localhost/a")
    expect(afterB.experimental?.connection_models?.[b.id]).toBeUndefined()
    expect(afterB.experimental?.connection_models?.[a.id]).toBeDefined()
    yield* Effect.promise(() => client.credential.remove({ credentialID: a.id }))
    expect((yield* document()).experimental?.connection_models?.[a.id]).toBeUndefined()
    const next = yield* Effect.promise(() =>
      client.credential.create({ integrationID: "local", label: "new", value: { type: "key", key: "third" } }),
    )
    yield* Effect.promise(() =>
      client.experimental.config.update({
        experimental: {
          model_credential: next.id,
          model_reset: true,
          model_base_url: "http://localhost/new",
          model_list: { local: {} },
        },
      }),
    )
    const restored = yield* document()
    expect(restored.providers?.local.settings?.baseURL).toBe("http://localhost/new")
    expect(restored.experimental?.model_list?.local).toEqual({})
    expect(restored.experimental?.connection_models?.[a.id]).toBeUndefined()
    expect(restored.experimental?.connection_models?.[b.id]).toBeUndefined()
  }),
)
