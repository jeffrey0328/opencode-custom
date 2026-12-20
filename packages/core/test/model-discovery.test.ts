import { expect } from "bun:test"
import { Deferred, Effect, Fiber } from "effect"
import { adjust } from "effect/testing/TestClock"
import { ModelDiscovery } from "../src/model-discovery"
import { Model } from "../src/model"
import { ModelsDev } from "../src/models-dev"
import { it } from "./lib/effect"

it.live("normalizes and deduplicates discovered models", () =>
  Effect.gen(function* () {
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch() {
        return Response.json({
          data: [
            { id: "  model-a  ", name: "", context: 100 },
            { id: "model-a", name: "Later", context: 200 },
            { id: "   ", name: "Blank" },
            { id: "", name: "Empty" },
            { id: "model-b", name: "  " },
            { id: " model-c ", name: " First " },
            { id: "model-c", name: "Second" },
            { id: "form-secret" },
            { id: "model-d", name: "form-secret", input: ["text", "form-secret"] },
          ],
        })
      },
    })
    yield* Effect.addFinalizer(() => Effect.sync(() => server.stop(true)))
    expect(
      yield* ModelDiscovery.discover({
        providerID: "custom",
        baseURL: `http://127.0.0.1:${server.port}/v1`,
        apiKey: "form-secret",
      }),
    ).toEqual([
      { id: "model-a", context: 100 },
      { id: "model-b" },
      { id: "model-c", name: " First " },
      { id: "model-d", input: ["text"] },
    ])
  }),
)

it.live("reports only the successful OpenAI root fallback as an API path", () =>
  Effect.gen(function* () {
    let rootWorks = true
    const seen: Array<{ path: string; auth: string | null }> = []
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        const path = new URL(request.url).pathname
        seen.push({ path, auth: request.headers.get("authorization") })
        if (request.headers.get("authorization") === "Bearer bad") return Response.json({}, { status: 401 })
        if (path === "/models" && !rootWorks) return Response.json({}, { status: 404 })
        return Response.json({ data: [{ id: "local" }] })
      },
    })
    yield* Effect.addFinalizer(() => Effect.sync(() => server.stop(true)))
    const baseURL = `http://127.0.0.1:${server.port}`
    const input = { providerID: "custom", baseURL, apiKey: "fake", protocol: "openai" as const }
    expect(yield* ModelDiscovery.discoverWithPath(input)).toEqual({ data: [{ id: "local" }] })
    rootWorks = false
    expect(yield* ModelDiscovery.discoverWithPath(input)).toEqual({ data: [{ id: "local" }], apiPath: "/v1" })
    expect(yield* ModelDiscovery.discoverWithPath({ ...input, protocol: "openai-responses" })).toEqual({
      data: [{ id: "local" }],
      apiPath: "/v1",
    })
    expect(yield* ModelDiscovery.discoverWithPath({ ...input, baseURL: `${baseURL}/v1` })).toEqual({
      data: [{ id: "local" }],
    })
    expect(yield* ModelDiscovery.discoverWithPath({ ...input, baseURL: `${baseURL}/prefix` })).toEqual({
      data: [{ id: "local" }],
    })
    expect(yield* ModelDiscovery.discoverWithPath({ ...input, protocol: "anthropic" })).toEqual({
      data: [{ id: "local" }],
    })
    expect((yield* ModelDiscovery.discoverWithPath({ ...input, apiKey: "bad" }).pipe(Effect.flip)).reason).toBe(
      "authentication",
    )
    expect(seen.filter((request) => request.auth === "Bearer fake").length).toBeGreaterThan(0)
  }),
)

it.effect("reports a discovery timeout when the provider does not respond", () =>
  Effect.gen(function* () {
    const arrived = yield* Deferred.make<void>()
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch() {
        Deferred.doneUnsafe(arrived, Effect.void)
        return new Promise<Response>(() => {})
      },
    })
    yield* Effect.addFinalizer(() => Effect.sync(() => server.stop(true)))
    const fiber = yield* ModelDiscovery.discover({
      providerID: "custom",
      baseURL: `http://127.0.0.1:${server.port}/v1`,
    }).pipe(Effect.flip, Effect.forkChild({ startImmediately: true }))
    yield* Deferred.await(arrived)
    yield* adjust("10 seconds")
    expect((yield* Fiber.join(fiber)).reason).toBe("timeout")
  }),
)

it.live("queries only the explicit address with its own key and does not follow redirects", () =>
  Effect.gen(function* () {
    const requests: { path: string; authorization: string | null }[] = []
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        const url = new URL(request.url)
        requests.push({ path: url.pathname, authorization: request.headers.get("authorization") })
        if (url.pathname === "/redirect/models") return Response.redirect(`${url.origin}/other/models`)
        return Response.json({ data: [{ id: "example" }, { id: "form-secret" }] })
      },
    })
    yield* Effect.addFinalizer(() => Effect.sync(() => server.stop(true)))
    const origin = `http://127.0.0.1:${server.port}`
    const saved = { baseURL: `${origin}/saved`, apiKey: "saved-secret" }
    expect(
      yield* ModelDiscovery.discover({ providerID: "custom", baseURL: `${origin}/v1`, apiKey: "form-secret" }, saved),
    ).toEqual([{ id: "example" }])
    expect(requests[0]).toEqual({ path: "/v1/models", authorization: "Bearer form-secret" })
    yield* ModelDiscovery.discover({ providerID: "custom", baseURL: `${origin}/v1` }, saved)
    expect(requests[1]?.authorization).toBeNull()
    yield* ModelDiscovery.discover({ providerID: "custom" }, saved)
    expect(requests[2]).toEqual({ path: "/saved/models", authorization: "Bearer saved-secret" })
    yield* ModelDiscovery.discover({ providerID: "custom", baseURL: `${origin}/redirect` }, saved).pipe(Effect.flip)
    expect(requests.map((request) => request.path)).toEqual([
      "/v1/models",
      "/v1/models",
      "/saved/models",
      "/redirect/models",
    ])
  }),
)

it.live("tries /v1 for discovery when the address has no path", () =>
  Effect.gen(function* () {
    const requests: string[] = []
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        const url = new URL(request.url)
        requests.push(url.pathname)
        if (url.pathname === "/v1/models") return Response.json({ data: [{ id: "claude-gateway" }] })
        return new Response("<!DOCTYPE html><html></html>", { headers: { "content-type": "text/html" } })
      },
    })
    yield* Effect.addFinalizer(() => Effect.sync(() => server.stop(true)))
    const origin = `http://127.0.0.1:${server.port}`
    expect(yield* ModelDiscovery.discover({ providerID: "custom", baseURL: origin, protocol: "anthropic" })).toEqual([
      { id: "claude-gateway" },
    ])
    expect(requests).toEqual(["/models", "/v1/models"])
    requests.splice(0)
    expect(yield* ModelDiscovery.discover({ providerID: "custom", baseURL: `${origin}/v1` })).toEqual([
      { id: "claude-gateway" },
    ])
    expect(requests).toEqual(["/v1/models"])
  }),
)

it.live("discovers Anthropic pages without leaking credentials or following redirects", () =>
  Effect.gen(function* () {
    const requests: { path: string; cursor: string | null; key: string | null; version: string | null }[] = []
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        const url = new URL(request.url)
        const cursor = url.searchParams.get("after_id")
        requests.push({
          path: url.pathname,
          cursor,
          key: request.headers.get("x-api-key"),
          version: request.headers.get("anthropic-version"),
        })
        if (url.pathname === "/redirect/models") return Response.redirect(`${url.origin}/target/models`)
        if (url.pathname === "/cycle/models")
          return Response.json({ data: [{ id: "same" }], has_more: true, last_id: "same" })
        if (url.pathname === "/bounded/models")
          return Response.json({ data: [], has_more: true, last_id: String(Number(cursor ?? "0") + 1) })
        if (url.pathname === "/gateway/models")
          return Response.json({ object: "list", data: [{ id: "claude-gateway" }] })
        if (cursor)
          return Response.json({
            data: [{ id: "a" }, { id: "b", display_name: "secret" }, { id: "secret" }],
            has_more: false,
            last_id: "b",
          })
        return Response.json({
          data: [{ id: "a", display_name: "Alpha", max_input_tokens: 1000, max_tokens: 100 }],
          has_more: true,
          last_id: "a",
        })
      },
    })
    yield* Effect.addFinalizer(() => Effect.sync(() => server.stop(true)))
    const origin = `http://127.0.0.1:${server.port}`
    const saved = { baseURL: `${origin}/saved`, apiKey: "saved-secret" }
    expect(
      yield* ModelDiscovery.discover(
        { providerID: "custom", protocol: "anthropic", baseURL: `${origin}/v1`, apiKey: "secret" },
        saved,
      ),
    ).toEqual([{ id: "a", name: "Alpha", context: 1000, output: 100 }, { id: "b" }])
    expect(requests.slice(0, 2)).toEqual([
      { path: "/v1/models", cursor: null, key: "secret", version: "2023-06-01" },
      { path: "/v1/models", cursor: "a", key: "secret", version: "2023-06-01" },
    ])
    yield* ModelDiscovery.discover({ providerID: "custom", protocol: "anthropic", baseURL: `${origin}/v1` }, saved)
    expect(requests[2]?.key).toBeNull()
    yield* ModelDiscovery.discover({ providerID: "custom", protocol: "anthropic" }, saved)
    expect(requests[4]?.key).toBe("saved-secret")
    expect(
      yield* ModelDiscovery.discover({ providerID: "custom", protocol: "anthropic", baseURL: `${origin}/gateway` }),
    ).toEqual([{ id: "claude-gateway" }])
    yield* ModelDiscovery.discover(
      { providerID: "custom", protocol: "anthropic", baseURL: `${origin}/redirect` },
      saved,
    ).pipe(Effect.flip)
    yield* ModelDiscovery.discover({ providerID: "custom", protocol: "anthropic", baseURL: `${origin}/cycle` }).pipe(
      Effect.flip,
    )
    yield* ModelDiscovery.discover({ providerID: "custom", protocol: "anthropic", baseURL: `${origin}/bounded` }).pipe(
      Effect.flip,
    )
    expect(requests.filter((request) => request.path === "/bounded/models")).toHaveLength(100)
    expect(requests.some((request) => request.path === "/target/models")).toBeFalse()
  }),
)

it.live("discovers Google models with x-goog-api-key, models/ stripping, filtering, and pagination", () =>
  Effect.gen(function* () {
    const requests: { path: string; pageToken: string | null; key: string | null }[] = []
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        const url = new URL(request.url)
        const pageToken = url.searchParams.get("pageToken")
        requests.push({ path: url.pathname, pageToken, key: request.headers.get("x-goog-api-key") })
        if (url.pathname === "/cycle/models" || url.pathname === "/cycle/v1beta/models")
          return Response.json({ models: [{ name: "models/same" }], nextPageToken: "loop" })
        if (pageToken === "page-2")
          return Response.json({
            models: [
              {
                name: "models/gemini-2.5-flash",
                displayName: "Gemini 2.5 Flash",
                inputTokenLimit: 1048576,
                outputTokenLimit: 65536,
                supportedGenerationMethods: ["generateContent"],
              },
              {
                name: "models/text-embedding-004",
                displayName: "Embedding",
                supportedGenerationMethods: ["embedContent"],
              },
            ],
          })
        return Response.json({
          models: [
            {
              name: "models/gemini-2.5-pro",
              displayName: "Gemini 2.5 Pro",
              inputTokenLimit: 1048576,
              outputTokenLimit: 65536,
              supportedGenerationMethods: ["generateContent", "countTokens"],
            },
          ],
          nextPageToken: "page-2",
        })
      },
    })
    yield* Effect.addFinalizer(() => Effect.sync(() => server.stop(true)))
    const origin = `http://127.0.0.1:${server.port}`
    expect(
      yield* ModelDiscovery.discover({
        providerID: "google",
        protocol: "google",
        baseURL: origin,
        apiKey: "google-secret",
      }),
    ).toEqual([
      { id: "gemini-2.5-pro", name: "Gemini 2.5 Pro", context: 1048576, output: 65536 },
      { id: "gemini-2.5-flash", name: "Gemini 2.5 Flash", context: 1048576, output: 65536 },
    ])
    expect(requests).toEqual([
      { path: "/v1beta/models", pageToken: null, key: "google-secret" },
      { path: "/v1beta/models", pageToken: "page-2", key: "google-secret" },
    ])
    yield* ModelDiscovery.discover({
      providerID: "google",
      protocol: "google",
      baseURL: `${origin}/cycle`,
      apiKey: "google-secret",
    }).pipe(Effect.flip)
  }),
)

it.live(
  "falls back across Google model discovery paths and classifies HTTP 400 API_KEY_INVALID as authentication",
  () =>
    Effect.gen(function* () {
      const requests: string[] = []
      const server = Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        fetch(request) {
          const url = new URL(request.url)
          requests.push(url.pathname)
          if (url.pathname === "/models" || url.pathname === "/proxy/v1beta/models")
            return Response.json({ models: [{ name: "models/gemini-proxy" }] })
          if (url.pathname === "/v1/models" || url.pathname === "/v1beta/models")
            return new Response(null, { status: 404 })
          if (url.pathname === "/proxy/models") return new Response(null, { status: 404 })
          if (url.pathname === "/bad-key-reason/models" || url.pathname === "/bad-key-reason/v1beta/models")
            return Response.json(
              {
                error: {
                  code: 400,
                  message: "Bad request.",
                  status: "INVALID_ARGUMENT",
                  details: [{ reason: "API_KEY_INVALID" }],
                },
              },
              { status: 400 },
            )
          if (url.pathname === "/bad-key-message/models" || url.pathname === "/bad-key-message/v1beta/models")
            return Response.json(
              { error: { code: 400, message: "API key not valid. Please pass a valid API key." } },
              { status: 400 },
            )
          return new Response(null, { status: 404 })
        },
      })
      yield* Effect.addFinalizer(() => Effect.sync(() => server.stop(true)))
      const origin = `http://127.0.0.1:${server.port}`

      expect(yield* ModelDiscovery.discover({ providerID: "google", protocol: "google", baseURL: origin })).toEqual([
        { id: "gemini-proxy" },
      ])
      expect(requests).toEqual(["/v1beta/models", "/models"])

      requests.splice(0)
      expect(
        yield* ModelDiscovery.discover({ providerID: "google", protocol: "google", baseURL: `${origin}/proxy` }),
      ).toEqual([{ id: "gemini-proxy" }])
      expect(requests).toEqual(["/proxy/models", "/proxy/v1beta/models"])

      requests.splice(0)
      yield* ModelDiscovery.discover({ providerID: "google", protocol: "google", baseURL: `${origin}/v1` }).pipe(
        Effect.flip,
      )
      expect(requests).toEqual(["/v1/models"])

      const reasonError = yield* ModelDiscovery.discover({
        providerID: "google",
        protocol: "google",
        baseURL: `${origin}/bad-key-reason`,
        apiKey: "invalid",
      }).pipe(Effect.flip)
      expect(reasonError.reason).toBe("authentication")

      const messageError = yield* ModelDiscovery.discover({
        providerID: "google",
        protocol: "google",
        baseURL: `${origin}/bad-key-message`,
        apiKey: "invalid",
      }).pipe(Effect.flip)
      expect(messageError.reason).toBe("authentication")
    }),
)

it.live("suggests bundled model parameters and leaves unknown IDs untouched", () =>
  Effect.gen(function* () {
    const snapshots = yield* ModelsDev.bundledSnapshot(false).pipe(Effect.orDie)
    expect(snapshots.find((item) => item.info.id === "openai")?.info.settings?.baseURL).toBe(
      "https://api.openai.com/v1",
    )
    const router = snapshots.find((item) => item.info.id === "openrouter")
    expect(router?.info.package).toBe("@opencode/ai/providers/openrouter")
    expect(router?.info.settings?.baseURL).toBe("https://openrouter.ai/api/v1")
    expect(ModelDiscovery.suggest({ providerID: "unknown", id: "not-a-real-model-id" }, snapshots)).toEqual({
      id: "not-a-real-model-id",
    })
    const result = ModelDiscovery.suggest({ providerID: "openai", id: "gpt-4o" }, snapshots)
    expect(result.id).toBe("gpt-4o")
    expect("context" in result && result.context).toBeGreaterThan(0)
    expect(
      Object.keys(result).every((key) => ["id", "name", "context", "output", "input", "levels"].includes(key)),
    ).toBeTrue()
  }),
)

it.live("suggests parameters for a model only the refreshed catalog lists, whichever provider lists it", () =>
  Effect.gen(function* () {
    const bundled = yield* ModelsDev.bundledSnapshot(false).pipe(Effect.orDie)
    const flash = bundled.flatMap((item) => item.models).find((model) => model.id === "deepseek-v4.1-flash")
    if (!flash) return yield* Effect.die(new Error("The bundled catalog has no deepseek-v4.1-flash"))
    const newer = Model.Info.make({ ...flash, id: Model.ID.make("deepseek-v4.1-flash-1214") })
    // The refreshed catalog lists the newer model under another provider than the one being configured.
    const refreshed: readonly ModelsDev.Snapshot[] = bundled.map((item) =>
      item.info.id === "alibaba-cn" ? { ...item, models: [...item.models, newer] } : item,
    )
    const input = { providerID: "aihubmix", id: "deepseek-v4.1-flash-1214" }
    expect(ModelDiscovery.suggest(input, bundled)).toEqual({ id: input.id })
    expect(ModelDiscovery.suggest(input, refreshed)).toMatchObject({
      id: input.id,
      context: flash.limit.context,
      levels: flash.variants.map((variant) => variant.id),
    })
  }),
)
