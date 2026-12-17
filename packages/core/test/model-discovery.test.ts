import { expect } from "bun:test"
import { Deferred, Effect, Fiber } from "effect"
import { adjust } from "effect/testing/TestClock"
import { ModelDiscovery } from "../src/model-discovery"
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
    yield* ModelDiscovery.discover({ providerID: "custom", baseURL: `${origin}/v1`, protocol: "google" }).pipe(
      Effect.flip,
    )
    expect(requests.map((request) => request.path)).toEqual([
      "/v1/models",
      "/v1/models",
      "/saved/models",
      "/redirect/models",
    ])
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
        if (url.pathname === "/gateway/models") return Response.json({ object: "list", data: [{ id: "claude-gateway" }] })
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

it.live("suggests bundled model parameters and leaves unknown IDs untouched", () =>
  Effect.gen(function* () {
    const snapshots = yield* ModelsDev.bundledSnapshot(false).pipe(Effect.orDie)
    expect(snapshots.find((item) => item.info.id === "openai")?.info.settings?.baseURL).toBe(
      "https://api.openai.com/v1",
    )
    const router = snapshots.find((item) => item.info.id === "openrouter")
    expect(router?.info.package).toBe("@opencode/ai/providers/openrouter")
    expect(router?.info.settings?.baseURL).toBe("https://openrouter.ai/api/v1")
    expect(yield* ModelDiscovery.suggest({ providerID: "unknown", id: "not-a-real-model-id" })).toEqual({
      id: "not-a-real-model-id",
    })
    const result = yield* ModelDiscovery.suggest({ providerID: "openai", id: "gpt-4o" })
    expect(result.id).toBe("gpt-4o")
    expect("context" in result && result.context).toBeGreaterThan(0)
    expect(
      Object.keys(result).every((key) => ["id", "name", "context", "output", "input", "levels"].includes(key)),
    ).toBeTrue()
  }),
)
