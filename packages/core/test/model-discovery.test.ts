import { expect } from "bun:test"
import { Effect } from "effect"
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
