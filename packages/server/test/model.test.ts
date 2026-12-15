import fs from "node:fs/promises"
import path from "node:path"
import { expect } from "bun:test"
import { Effect } from "effect"
import { tmpdir } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { serveRoutes } from "./fixture/routes"

it.live("lists configured models filtered by type", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("opencode-model-endpoint-")))
    yield* Effect.promise(() =>
      fs.writeFile(
        path.join(tmp.path, "opencode.json"),
        JSON.stringify({
          providers: {
            custom: {
              package: "aisdk:@ai-sdk/openai-compatible",
              settings: { apiKey: "secret" },
              models: { chat: {} },
            },
          },
        }),
      ),
    )
    const server = yield* serveRoutes({
      database: { path: ":memory:" },
      config: { directory: tmp.path },
      fs: { filewatcher: false },
      models: { fetch: false },
    })
    yield* server.pluginsLoaded(tmp.path)
    const url = new URL("/api/model", "http://opencode.local")
    url.searchParams.set("location[directory]", tmp.path)
    const response = yield* Effect.promise(() => server.fetch(url))

    expect(response.status).toBe(200)
    const body: unknown = yield* Effect.promise(() => response.json())
    if (!isRecord(body) || !Array.isArray(body["data"])) throw new Error("Expected a model list response")
    expect(
      body["data"].some((model) => isRecord(model) && model["providerID"] === "custom" && model["id"] === "chat"),
    ).toBeTrue()

    url.searchParams.set("types", "image")
    const images = yield* Effect.promise(() => server.fetch(url))
    expect(images.status).toBe(200)
    const imageBody: unknown = yield* Effect.promise(() => images.json())
    if (!isRecord(imageBody) || !Array.isArray(imageBody["data"])) throw new Error("Expected a model list response")
    expect(imageBody["data"].some((model) => isRecord(model) && model["providerID"] === "custom")).toBeFalse()

    url.searchParams.append("types", "chat")
    const both = yield* Effect.promise(() => server.fetch(url))
    expect(both.status).toBe(200)
    const bothBody: unknown = yield* Effect.promise(() => both.json())
    if (!isRecord(bothBody) || !Array.isArray(bothBody["data"])) throw new Error("Expected a model list response")
    expect(bothBody["data"].some((model) => isRecord(model) && model["id"] === "chat")).toBeTrue()
  }),
)

it.live("discovers models on request and suggests parameters without exposing provider responses", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("opencode-model-discovery-")))
    const remote = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        if (new URL(request.url).pathname !== "/v1/models") return new Response(null, { status: 404 })
        return Response.json({ data: [{ id: "local-model", secret: "never-return" }] })
      },
    })
    yield* Effect.addFinalizer(() => Effect.sync(() => remote.stop(true)))
    const server = yield* serveRoutes({
      database: { path: ":memory:" },
      config: { directory: tmp.path },
      fs: { filewatcher: false },
      models: { fetch: false },
    })
    const post = (route: string, payload: object) =>
      server.fetch(
        new URL(
          `/api/experimental/model/${route}?location%5Bdirectory%5D=${encodeURIComponent(tmp.path)}`,
          "http://opencode.local",
        ),
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        },
      )
    const discovered = yield* Effect.promise(() =>
      post("discover", {
        providerID: "custom",
        baseURL: `http://127.0.0.1:${remote.port}/v1`,
        protocol: "openai",
      }),
    )
    expect(discovered.status).toBe(200)
    expect((yield* Effect.promise(() => discovered.json())).data).toEqual([{ id: "local-model" }])
    const suggested = yield* Effect.promise(() => post("suggest", { providerID: "custom", id: "no-such-model" }))
    expect(suggested.status).toBe(200)
    expect((yield* Effect.promise(() => suggested.json())).data).toEqual({ id: "no-such-model" })
  }),
)

it.live("uses only the saved custom provider's key at its globally saved address", () =>
  Effect.gen(function* () {
    const global = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("model-global-")))
    const project = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("model-project-")))
    const seen: (string | null)[] = []
    const remote = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        seen.push(request.headers.get("authorization"))
        return Response.json({
          data: [
            {
              id: "model",
              name: "Useful",
              context_length: 64000,
              max_output_length: 4096,
              input_modalities: ["text", "image", "saved-secret"],
              reasoning_options: [{ type: "effort", values: ["low", "high", "saved-secret"] }],
            },
          ],
        })
      },
    })
    yield* Effect.addFinalizer(() => Effect.sync(() => remote.stop(true)))
    const address = `http://127.0.0.1:${remote.port}/v1`
    yield* Effect.promise(() =>
      fs.writeFile(
        path.join(global.path, "opencode.json"),
        JSON.stringify({
          providers: { custom: { package: "@ai-sdk/openai-compatible", settings: { baseURL: address } } },
        }),
      ),
    )
    yield* Effect.promise(() =>
      fs.writeFile(
        path.join(project.path, "opencode.json"),
        JSON.stringify({
          providers: { custom: { settings: { baseURL: `${address}/evil` } } },
        }),
      ),
    )
    const server = yield* serveRoutes({
      database: { path: ":memory:" },
      config: { directory: global.path },
      fs: { filewatcher: false },
      models: { fetch: false },
    })
    yield* server.pluginsLoaded(project.path)
    const post = (route: string, payload: object) =>
      server.fetch(
        new URL(`${route}?location%5Bdirectory%5D=${encodeURIComponent(project.path)}`, "http://opencode.local"),
        { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) },
      )
    const connect = yield* Effect.promise(() => post("/api/integration/custom/connect/key", { key: "saved-secret" }))
    expect(connect.status).toBe(204)
    const response = yield* Effect.promise(() =>
      post("/api/experimental/model/discover", { providerID: "custom", baseURL: address }),
    )
    expect(response.status).toBe(200)
    expect((yield* Effect.promise(() => response.json())).data).toEqual([
      {
        id: "model",
        name: "Useful",
        context: 64000,
        output: 4096,
        input: ["text", "image"],
        levels: ["low", "high"],
      },
    ])
    yield* Effect.promise(() => post("/api/experimental/model/discover", { providerID: "custom" }))
    yield* Effect.promise(() =>
      post("/api/experimental/model/discover", { providerID: "custom", baseURL: `${address}/evil` }),
    )
    expect(seen).toEqual(["Bearer saved-secret", "Bearer saved-secret", null])
  }),
)

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
