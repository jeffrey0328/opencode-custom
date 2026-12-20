import fs from "node:fs/promises"
import net from "node:net"
import path from "node:path"
import { expect, spyOn } from "bun:test"
import { Context, Effect, Option } from "effect"
import { FetchHttpClient } from "effect/http"
import { LocationServiceMap } from "@opencode/core/location-service-map"
import { Credential } from "@opencode/core/credential"
import { Integration } from "@opencode/core/integration"
import { Location } from "@opencode/schema/location"
import { AbsolutePath } from "@opencode/schema/schema"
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
        if (request.headers.has("anthropic-version"))
          return Response.json({
            data: [{ id: "claude-local", display_name: "Claude", max_input_tokens: 1000, max_tokens: 100 }],
            has_more: false,
            last_id: "claude-local",
          })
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
    const anthropic = yield* Effect.promise(() =>
      post("discover", {
        providerID: "custom",
        baseURL: `http://127.0.0.1:${remote.port}/v1`,
        protocol: "anthropic",
      }),
    )
    expect(anthropic.status).toBe(200)
    expect((yield* Effect.promise(() => anthropic.json())).data).toEqual([
      { id: "claude-local", name: "Claude", context: 1000, output: 100 },
    ])
    const suggested = yield* Effect.promise(() => post("suggest", { providerID: "custom", id: "no-such-model" }))
    expect(suggested.status).toBe(200)
    expect((yield* Effect.promise(() => suggested.json())).data).toEqual({ id: "no-such-model" })
  }),
)

it.live("verifies models with a minimal request for each protocol", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("model-verify-")))
    const requests: { path: string; headers: Headers; body: unknown }[] = []
    const remote = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(request) {
        const url = new URL(request.url)
        requests.push({ path: url.pathname, headers: request.headers, body: await request.json() })
        if (url.pathname.endsWith("/chat/completions"))
          return Response.json({ choices: [{ message: { role: "assistant", content: "ok" }, finish_reason: "stop" }] })
        if (url.pathname.endsWith("/responses"))
          return Response.json({
            output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: "ok" }] }],
          })
        if (url.pathname.endsWith("/messages"))
          return Response.json({ type: "message", role: "assistant", content: [{ type: "text", text: "ok" }] })
        return Response.json({ candidates: [{ content: { role: "model", parts: [{ text: "ok" }] } }] })
      },
    })
    yield* Effect.addFinalizer(() => Effect.sync(() => remote.stop(true)))
    const server = yield* serveRoutes({
      database: { path: ":memory:" },
      config: { directory: tmp.path },
      fs: { filewatcher: false },
      models: { fetch: false },
    })
    for (const protocol of ["openai", "openai-responses", "anthropic", "google"] as const) {
      const response = yield* Effect.promise(() =>
        server.fetch(
          new URL(
            `/api/experimental/model/verify?location%5Bdirectory%5D=${encodeURIComponent(tmp.path)}`,
            "http://opencode.local",
          ),
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              providerID: "custom",
              id: "local-model",
              protocol,
              baseURL: `http://127.0.0.1:${remote.port}/v1`,
              apiKey: "form-secret",
            }),
          },
        ),
      )
      expect(response.status).toBe(200)
      expect((yield* Effect.promise(() => response.json())).data).toEqual({ status: "ok" })
    }
    expect(requests).toHaveLength(4)
    expect(requests[0]?.path).toBe("/v1/chat/completions")
    expect(requests[1]?.path).toBe("/v1/responses")
    expect(requests[2]?.path).toBe("/v1/messages")
    expect(requests[3]?.path).toContain("local-model")
    expect(requests[0]?.headers.get("authorization")).toBe("Bearer form-secret")
    expect(requests[2]?.headers.get("x-api-key")).toBe("form-secret")
    expect(requests[3]?.headers.get("x-goog-api-key")).toBe("form-secret")
    for (const request of requests) {
      if (!isRecord(request.body)) throw new Error("Expected a JSON request body")
      expect(JSON.stringify(request.body).length).toBeLessThan(2048)
    }
    for (const request of requests.slice(0, 3)) {
      if (!isRecord(request.body)) throw new Error("Expected a JSON request body")
      expect(request.body["model"]).toBe("local-model")
      const limit = request.body["max_tokens"] ?? request.body["max_output_tokens"]
      expect(typeof limit === "number" && limit > 0 && limit <= 32).toBeTrue()
    }
    const google = requests[3]?.body
    if (!isRecord(google) || !isRecord(google["generationConfig"])) throw new Error("Expected Google generation config")
    expect(google["generationConfig"]["maxOutputTokens"]).toBeGreaterThan(0)
    expect(google["generationConfig"]["maxOutputTokens"]).toBeLessThanOrEqual(32)
  }),
)

it.live("treats a reasoning model's reply cut off by the verification token limit as a working model", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("model-verify-reasoning-")))
    const answers = new Map<string, unknown>([
      // The model thought through the whole limit and wrote no text, as the AIHubMix reasoning models do.
      ["thinker", { choices: [{ message: { role: "assistant", reasoning_content: "hmm" }, finish_reason: "length" }] }],
      ["thinker-empty-text", { choices: [{ message: { role: "assistant", content: "" }, finish_reason: "length" }] }],
      ["silent", { choices: [{ message: { role: "assistant", content: "" }, finish_reason: "stop" }] }],
    ])
    const remote = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(request) {
        const body = await request.json()
        return Response.json(isRecord(body) ? answers.get(String(body["model"])) : undefined)
      },
    })
    yield* Effect.addFinalizer(() => Effect.sync(() => remote.stop(true)))
    const server = yield* serveRoutes({
      database: { path: ":memory:" },
      config: { directory: tmp.path },
      fs: { filewatcher: false },
      models: { fetch: false },
    })
    const verify = (id: string) =>
      Effect.promise(async () => {
        const response = await server.fetch(
          new URL(
            `/api/experimental/model/verify?location%5Bdirectory%5D=${encodeURIComponent(tmp.path)}`,
            "http://opencode.local",
          ),
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              providerID: "custom",
              id,
              protocol: "openai",
              baseURL: `http://127.0.0.1:${remote.port}/v1`,
              apiKey: "form-secret",
            }),
          },
        )
        return { status: response.status, data: (await response.json()).data }
      })
    expect(yield* verify("thinker")).toEqual({ status: 200, data: { status: "ok" } })
    expect(yield* verify("thinker-empty-text")).toEqual({ status: 200, data: { status: "ok" } })
    // A reply that ended on its own with no text is still not a working model.
    expect(yield* verify("silent")).toEqual({ status: 200, data: { status: "failed" } })
  }),
)

it.live("verifies an Anthropic-compatible reasoning model whose token limit is spent on thinking", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("model-verify-anthropic-reasoning-")))
    const remote = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch() {
        return Response.json({ type: "message", content: [], stop_reason: "max_tokens" })
      },
    })
    yield* Effect.addFinalizer(() => Effect.sync(() => remote.stop(true)))
    const server = yield* serveRoutes({
      database: { path: ":memory:" },
      config: { directory: tmp.path },
      fs: { filewatcher: false },
      models: { fetch: false },
    })
    const response = yield* Effect.promise(() =>
      server.fetch(
        new URL(
          `/api/experimental/model/verify?location%5Bdirectory%5D=${encodeURIComponent(tmp.path)}`,
          "http://opencode.local",
        ),
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            providerID: "minimax-coding-plan",
            id: "MiniMax-M2.1",
            protocol: "anthropic",
            baseURL: `http://127.0.0.1:${remote.port}/anthropic/v1`,
            apiKey: "form-secret",
          }),
        },
      ),
    )
    expect(response.status).toBe(200)
    expect((yield* Effect.promise(() => response.json())).data).toEqual({ status: "ok" })
  }),
)

it.live("classifies verification failures without exposing provider responses or following redirects", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("model-verify-failures-")))
    const paths: string[] = []
    const remote = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        const url = new URL(request.url)
        paths.push(url.pathname)
        const scenario = url.pathname.split("/")[1]
        if (scenario === "redirect") return Response.redirect(`${url.origin}/target/chat/completions`)
        if (scenario === "empty") return new Response(null, { status: 200 })
        if (scenario === "error") return Response.json({ error: { message: "form-secret private-provider-detail" } })
        if (scenario === "quota")
          return Response.json({ error: { code: "insufficient_quota", message: "form-secret" } }, { status: 429 })
        if (scenario === "quota200") return Response.json({ error: { code: "insufficient_quota" } })
        if (scenario === "auth200") return Response.json({ error: { type: "authentication_error" } })
        if (scenario === "permission200") return Response.json({ error: { status: "PERMISSION_DENIED" } })
        if (scenario === "missing200") return Response.json({ error: { type: "not_found_error" } })
        if (scenario === "rate200") return Response.json({ error: { type: "rate_limit_error" } })
        const code = Number(scenario)
        return Response.json({ error: { message: "form-secret private-provider-detail" } }, { status: code })
      },
    })
    yield* Effect.addFinalizer(() => Effect.sync(() => remote.stop(true)))
    const server = yield* serveRoutes({
      database: { path: ":memory:" },
      config: { directory: tmp.path },
      fs: { filewatcher: false },
      models: { fetch: false },
    })
    for (const [scenario, status] of [
      ["401", "authentication"],
      ["402", "quota"],
      ["403", "permission"],
      ["404", "not_found"],
      ["429", "rate_limit"],
      ["quota", "quota"],
      ["quota200", "quota"],
      ["auth200", "authentication"],
      ["permission200", "permission"],
      ["missing200", "not_found"],
      ["rate200", "rate_limit"],
      ["500", "failed"],
      ["empty", "failed"],
      ["error", "failed"],
      ["redirect", "failed"],
    ]) {
      const response = yield* Effect.promise(() =>
        server.fetch(
          new URL(
            `/api/experimental/model/verify?location%5Bdirectory%5D=${encodeURIComponent(tmp.path)}`,
            "http://opencode.local",
          ),
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              providerID: "custom",
              id: "local-model",
              protocol: "openai",
              baseURL: `http://127.0.0.1:${remote.port}/${scenario}`,
              apiKey: "form-secret",
            }),
          },
        ),
      )
      expect(response.status).toBe(200)
      const text = yield* Effect.promise(() => response.text())
      expect(JSON.parse(text).data).toEqual({ status })
      expect(text).not.toContain("form-secret")
      expect(text).not.toContain("private-provider-detail")
    }
    expect(paths).not.toContain("/target/chat/completions")
  }),
)

it.live("classifies discovery failures without exposing provider details", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("model-discovery-errors-")))
    const remote = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        const scenario = new URL(request.url).pathname.split("/")[1]
        if (scenario === "quota200")
          return Response.json({ error: { code: "insufficient_quota", message: "private-secret" } })
        if (scenario === "empty") return Response.json({ data: [] })
        return Response.json({ error: { message: "private-secret" } }, { status: Number(scenario) })
      },
    })
    yield* Effect.addFinalizer(() => Effect.sync(() => remote.stop(true)))
    const server = yield* serveRoutes({
      database: { path: ":memory:" },
      config: { directory: tmp.path },
      fs: { filewatcher: false },
      models: { fetch: false },
    })
    for (const [scenario, reason] of [
      ["401", "authentication"],
      ["402", "quota"],
      ["403", "permission"],
      ["404", "not_found"],
      ["429", "rate_limit"],
      ["500", "failed"],
      ["quota200", "quota"],
    ] as const) {
      const response = yield* Effect.promise(() =>
        server.fetch(
          new URL(
            `/api/experimental/model/discover?location%5Bdirectory%5D=${encodeURIComponent(tmp.path)}`,
            "http://opencode.local",
          ),
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              providerID: "custom",
              protocol: "openai",
              baseURL: `http://127.0.0.1:${remote.port}/${scenario}`,
              apiKey: "private-secret",
            }),
          },
        ),
      )
      expect(response.status).toBe(400)
      const text = yield* Effect.promise(() => response.text())
      expect(JSON.parse(text)).toMatchObject({ kind: "model_discovery", field: reason })
      expect(text).not.toContain("private-secret")
    }
    const empty = yield* Effect.promise(() =>
      server.fetch(
        new URL(
          `/api/experimental/model/discover?location%5Bdirectory%5D=${encodeURIComponent(tmp.path)}`,
          "http://opencode.local",
        ),
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            providerID: "custom",
            protocol: "openai",
            baseURL: `http://127.0.0.1:${remote.port}/empty`,
          }),
        },
      ),
    )
    expect((yield* Effect.promise(() => empty.json())).data).toEqual([])
  }),
)

it.live("reports connection failures and unsupported providers without exposing secrets", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("model-verify-connection-")))
    const remote = net.createServer((socket) => socket.once("data", () => socket.destroy()))
    yield* Effect.promise(() => new Promise<void>((resolve) => remote.listen(0, "127.0.0.1", resolve)))
    yield* Effect.addFinalizer(() => Effect.sync(() => remote.close()))
    const address = remote.address()
    if (!address || typeof address === "string") throw new Error("Expected a TCP address")
    const server = yield* serveRoutes({
      database: { path: ":memory:" },
      config: { directory: tmp.path },
      fs: { filewatcher: false },
      models: { fetch: false },
    })
    const verify = (payload: object) =>
      server.fetch(
        new URL(
          `/api/experimental/model/verify?location%5Bdirectory%5D=${encodeURIComponent(tmp.path)}`,
          "http://opencode.local",
        ),
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        },
      )
    for (const [payload, status] of [
      [
        {
          providerID: "custom",
          id: "model",
          protocol: "openai",
          baseURL: `http://127.0.0.1:${address.port}/v1`,
          apiKey: "form-secret",
        },
        "connection",
      ],
      [{ providerID: "unknown-custom-provider", id: "model", apiKey: "form-secret" }, "unsupported"],
    ] as const) {
      const response = yield* Effect.promise(() => verify(payload))
      expect(response.status).toBe(200)
      const text = yield* Effect.promise(() => response.text())
      expect(JSON.parse(text).data).toEqual({ status })
      expect(text).not.toContain("form-secret")
    }
    const discovery = yield* Effect.promise(() =>
      server.fetch(
        new URL(
          `/api/experimental/model/discover?location%5Bdirectory%5D=${encodeURIComponent(tmp.path)}`,
          "http://opencode.local",
        ),
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            providerID: "custom",
            protocol: "openai",
            baseURL: `http://127.0.0.1:${address.port}/v1`,
            apiKey: "form-secret",
          }),
        },
      ),
    )
    expect(discovery.status).toBe(400)
    const text = yield* Effect.promise(() => discovery.text())
    expect(JSON.parse(text)).toMatchObject({ kind: "model_discovery", field: "connection" })
    expect(text).not.toContain("form-secret")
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
        if (new URL(request.url).pathname.endsWith("/chat/completions"))
          return Response.json({ choices: [{ message: { role: "assistant", content: "ok" }, finish_reason: "stop" }] })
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
    const second = yield* Effect.promise(() =>
      post("/api/credential", {
        id: "cred_second",
        integrationID: "custom",
        value: { type: "key", key: "second-secret" },
        activate: false,
      }),
    )
    expect(second.status).toBe(200)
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
    const verify = (payload: object) =>
      post("/api/experimental/model/verify", { providerID: "custom", id: "model", protocol: "openai", ...payload })
    for (const payload of [
      { baseURL: address },
      {},
      { baseURL: `${address}/evil` },
      { baseURL: address, apiKey: "new-secret" },
      { baseURL: address, credentialID: "cred_second" },
    ]) {
      const verified = yield* Effect.promise(() => verify(payload))
      expect(verified.status).toBe(200)
      expect((yield* Effect.promise(() => verified.json())).data).toEqual({ status: "ok" })
    }
    expect(seen.slice(3)).toEqual([
      "Bearer saved-secret",
      "Bearer saved-secret",
      null,
      "Bearer new-secret",
      "Bearer second-secret",
    ])
    const count = seen.length
    const invalid = yield* Effect.promise(() => verify({ baseURL: address, credentialID: "cred_nonexistent" }))
    expect(invalid.status).toBe(200)
    expect((yield* Effect.promise(() => invalid.json())).data).toEqual({ status: "authentication" })
    expect(seen).toHaveLength(count)
  }),
)

it.live("keeps explicitly selected connection keys at their own discovery and verification endpoints", () =>
  Effect.gen(function* () {
    const global = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("model-scoped-global-")))
    const project = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("model-scoped-project-")))
    const seen: string[] = []
    const remote = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        seen.push(`${new URL(request.url).pathname} ${request.headers.get("authorization")}`)
        if (new URL(request.url).pathname.endsWith("/chat/completions"))
          return Response.json({ choices: [{ message: { role: "assistant", content: "ok" }, finish_reason: "stop" }] })
        return Response.json({ data: [{ id: "model" }] })
      },
    })
    yield* Effect.addFinalizer(() => Effect.sync(() => remote.stop(true)))
    const a = `http://127.0.0.1:${remote.port}/a`
    const b = `http://127.0.0.1:${remote.port}/b`
    yield* Effect.promise(() =>
      fs.writeFile(
        path.join(global.path, "opencode.json"),
        JSON.stringify({
          providers: { custom: { package: "@ai-sdk/openai-compatible", settings: { baseURL: b } } },
          experimental: {
            connection_models: {
              cred_a: { custom: { list: {}, models: {}, base_url: a } },
              cred_b: { custom: { list: {}, models: {}, base_url: b } },
            },
          },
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
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        },
      )
    for (const [id, key, activate] of [
      ["cred_a", "secret-a", false],
      ["cred_b", "secret-b", true],
    ] as const) {
      const created = yield* Effect.promise(() =>
        post("/api/credential", { id, integrationID: "custom", value: { type: "key", key }, activate }),
      )
      expect(created.status).toBe(200)
    }
    for (const action of ["discover", "verify"]) {
      const response = yield* Effect.promise(() =>
        post(`/api/experimental/model/${action}`, {
          providerID: "custom",
          id: "model",
          protocol: "openai",
          credentialID: "cred_a",
        }),
      )
      expect(response.status).toBe(200)
    }
    expect(seen).toEqual(["/a/models Bearer secret-a", "/a/chat/completions Bearer secret-a"])
    const rejected = yield* Effect.promise(() =>
      post("/api/experimental/model/verify", {
        providerID: "custom",
        id: "model",
        protocol: "openai",
        credentialID: "cred_a",
        baseURL: b,
      }),
    )
    expect((yield* Effect.promise(() => rejected.json())).data).toEqual({ status: "authentication" })
    expect(seen).toHaveLength(2)
  }),
)

it.live("verifies the selected Google connection using its version marker after checking its bound URL", () =>
  Effect.gen(function* () {
    const global = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("model-google-scoped-")))
    const seen: string[] = []
    const remote = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        seen.push(`${new URL(request.url).pathname} ${request.headers.get("x-goog-api-key")}`)
        return Response.json({ candidates: [{ content: { parts: [{ text: "ok" }] } }] })
      },
    })
    yield* Effect.addFinalizer(() => Effect.sync(() => remote.stop(true)))
    const address = `http://127.0.0.1:${remote.port}/antigravity`
    yield* Effect.promise(() => fs.writeFile(path.join(global.path, "opencode.json"), JSON.stringify({
      experimental: { connection_models: { cred_google: { google: { base_url: address, list: {}, models: {
        "gemini-4-neon": { package: "@opencode/ai/providers/google", settings: { googleApiVersion: "v1beta" } },
      } } } } },
    })))
    const server = yield* serveRoutes({ database: { path: ":memory:" }, config: { directory: global.path }, fs: { filewatcher: false }, models: { fetch: false } })
    yield* server.pluginsLoaded(global.path)
    const post = (route: string, payload: object) => server.fetch(
      new URL(`${route}?location%5Bdirectory%5D=${encodeURIComponent(global.path)}`, "http://opencode.local"),
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) },
    )
    const created = yield* Effect.promise(() => post("/api/credential", {
      id: "cred_google", integrationID: "google", value: { type: "key", key: "scoped-secret", metadata: { modelBaseURL: address } },
    }))
    expect(created.status).toBe(200)
    const verified = yield* Effect.promise(() => post("/api/experimental/model/verify", {
      providerID: "google", id: "gemini-4-neon", credentialID: "cred_google", baseURL: address,
    }))
    expect((yield* Effect.promise(() => verified.json())).data).toEqual({ status: "ok" })
    const rejected = yield* Effect.promise(() => post("/api/experimental/model/verify", {
      providerID: "google", id: "gemini-4-neon", credentialID: "cred_google", baseURL: `${address}/other`,
    }))
    expect((yield* Effect.promise(() => rejected.json())).data).toEqual({ status: "authentication" })
    expect(seen).toEqual(["/antigravity/v1beta/models/gemini-4-neon:generateContent scoped-secret"])
  }),
)

it.live("discovers and verifies with an OAuth connection's resolved token, and fails a revoked refresh", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("model-oauth-credential-")))
    const seen: (string | null)[] = []
    const remote = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        seen.push(request.headers.get("authorization"))
        if (new URL(request.url).pathname.endsWith("/chat/completions"))
          return Response.json({ choices: [{ message: { role: "assistant", content: "ok" }, finish_reason: "stop" }] })
        return Response.json({ data: [{ id: "model" }] })
      },
    })
    yield* Effect.addFinalizer(() => Effect.sync(() => remote.stop(true)))
    const address = `http://127.0.0.1:${remote.port}/v1`
    yield* Effect.promise(() =>
      fs.writeFile(
        path.join(tmp.path, "opencode.json"),
        JSON.stringify({ providers: { custom: { package: "@ai-sdk/openai-compatible", settings: { baseURL: address } } } }),
      ),
    )
    const server = yield* serveRoutes({
      database: { path: ":memory:" },
      config: { directory: tmp.path },
      fs: { filewatcher: false },
      models: { fetch: false },
    })
    yield* server.pluginsLoaded(tmp.path)
    const locations = Context.get(server.context, LocationServiceMap.Service)
    const cached = yield* locations.contextEffectOption(
      Location.Ref.make({ directory: AbsolutePath.make(tmp.path) }),
    )
    if (Option.isNone(cached)) throw new Error("The Location's services are not cached")
    // The cached context is the one requests run through, so its Integration service is the handler's.
    const integrations = Context.get(cached.value, Integration.Service)
    const methodID = Integration.MethodID.make("device")
    const registration = (refresh: (value: Credential.OAuth) => Effect.Effect<Credential.OAuth, unknown>) => ({
      integrationID: Integration.ID.make("custom"),
      method: { id: methodID, type: "oauth" as const, label: "OAuth" },
      authorize: () => Effect.die("unused sign-in"),
      refresh,
    })
    yield* integrations.transform((editor) =>
      editor.method.update(
        registration((value) =>
          Effect.succeed(
            Credential.OAuth.make({
              ...value,
              access: "refreshed-access",
              refresh: "new-refresh",
              expires: Number.MAX_SAFE_INTEGER,
            }),
          ),
        ),
      ),
    )
    const post = (route: string, payload: object) =>
      server.fetch(
        new URL(`${route}?location%5Bdirectory%5D=${encodeURIComponent(tmp.path)}`, "http://opencode.local"),
        { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) },
      )
    const created = yield* Effect.promise(() =>
      post("/api/credential", {
        id: "cred_oauth",
        integrationID: "custom",
        label: "Work",
        value: { type: "oauth", methodID: "device", access: "old-access", refresh: "old-refresh", expires: 1 },
        activate: true,
      }),
    )
    expect(created.status).toBe(200)

    // The expiring grant refreshes before the request, and the refreshed token becomes the bearer.
    const discovered = yield* Effect.promise(() =>
      post("/api/experimental/model/discover", { providerID: "custom", protocol: "openai", credentialID: "cred_oauth" }),
    )
    expect(discovered.status).toBe(200)
    expect((yield* Effect.promise(() => discovered.json())).data).toEqual([{ id: "model" }])
    const verified = yield* Effect.promise(() =>
      post("/api/experimental/model/verify", {
        providerID: "custom",
        id: "model",
        protocol: "openai",
        credentialID: "cred_oauth",
      }),
    )
    expect((yield* Effect.promise(() => verified.json())).data).toEqual({ status: "ok" })
    expect(seen).toEqual(["Bearer refreshed-access", "Bearer refreshed-access"])

    // A revoked refresh is an authentication failure that reaches neither endpoint; the app's re-login offers the fix.
    yield* integrations.transform((editor) =>
      editor.method.update(registration(() => Effect.fail(new Error("revoked")))),
    )
    const revokedCreated = yield* Effect.promise(() =>
      post("/api/credential", {
        id: "cred_revoked",
        integrationID: "custom",
        label: "Revoked",
        value: { type: "oauth", methodID: "device", access: "dead-access", refresh: "dead-refresh", expires: 1 },
        activate: false,
      }),
    )
    expect(revokedCreated.status).toBe(200)
    const failed = yield* Effect.promise(() =>
      post("/api/experimental/model/discover", {
        providerID: "custom",
        protocol: "openai",
        credentialID: "cred_revoked",
      }),
    )
    expect(failed.status).toBe(400)
    expect((yield* Effect.promise(() => failed.json()))).toMatchObject({ kind: "model_discovery", field: "authentication" })
    const revokedVerify = yield* Effect.promise(() =>
      post("/api/experimental/model/verify", {
        providerID: "custom",
        id: "model",
        protocol: "openai",
        credentialID: "cred_revoked",
      }),
    )
    expect((yield* Effect.promise(() => revokedVerify.json())).data).toEqual({ status: "authentication" })
    expect(seen).toHaveLength(2)

    // A key credential keeps its own endpoint checks: a bound address that disagrees is a configuration failure.
    const boundCreated = yield* Effect.promise(() =>
      post("/api/credential", {
        id: "cred_bound",
        integrationID: "custom",
        label: "Bound",
        value: { type: "key", key: "bound-secret", metadata: { modelBaseURL: `${address}/evil` } },
        activate: false,
      }),
    )
    expect(boundCreated.status).toBe(200)
    const mismatched = yield* Effect.promise(() =>
      post("/api/experimental/model/discover", { providerID: "custom", protocol: "openai", credentialID: "cred_bound" }),
    )
    expect(mismatched.status).toBe(400)
    expect((yield* Effect.promise(() => mismatched.json()))).toMatchObject({ kind: "model_discovery", field: "configuration" })
    expect(seen).toHaveLength(2)
  }),
)

it.live("discovers the selected ChatGPT token-sharing account without sending it to another endpoint", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("model-chatgpt-")))
    const requests: { url: string; bearer: string | null; redirect: RequestRedirect | undefined }[] = []
    const original = globalThis.fetch
    // The production endpoint is fixed; intercept that address without sending fixture credentials over the network.
    const intercepted = spyOn(globalThis, "fetch").mockImplementation(Object.assign((input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input)
      if (!url.startsWith("https://api.openai.com/v1/models")) return original(input, init)
      requests.push({ url, bearer: new Headers(init?.headers).get("authorization"), redirect: init?.redirect })
      if (requests.length === 2) return Promise.resolve(new Response(null, { status: 401 }))
      if (requests.length === 3) return Promise.resolve(Response.redirect("https://example.invalid/models"))
      return Promise.resolve(Response.json({ models: [
        { slug: "modern-model", visibility: "list", supported_in_api: true },
        { slug: "hidden-model", visibility: "hide", supported_in_api: true },
        { slug: "unsupported-model", visibility: "list", supported_in_api: false },
      ] }))
    }, { preconnect: original.preconnect }))
    yield* Effect.addFinalizer(() => Effect.sync(() => intercepted.mockRestore()))
    const server = yield* serveRoutes({
      database: { path: ":memory:" },
      config: { directory: tmp.path },
      fs: { filewatcher: false },
      models: { fetch: false },
    })
    yield* server.pluginsLoaded(tmp.path)
    const post = (route: string, payload: object) =>
      server.fetch(
        new URL(`${route}?location%5Bdirectory%5D=${encodeURIComponent(tmp.path)}`, "http://opencode.local"),
        { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) },
      )
    for (const [id, access, activate] of [
      ["cred_selected", "selected-fixture", false],
      ["cred_active", "active-fixture", true],
    ] as const) {
      const created = yield* Effect.promise(() => post("/api/credential", {
        id,
        integrationID: "openai",
        value: { type: "oauth", methodID: "chatgpt-token-sharing", access, refresh: "fixture", expires: Number.MAX_SAFE_INTEGER },
        activate,
      }))
      expect(created.status).toBe(200)
    }
    const discover = (extra = {}) =>
      post("/api/experimental/model/discover", { providerID: "openai", credentialID: "cred_selected", ...extra })
    const result = yield* Effect.promise(() => discover())
    expect(result.status).toBe(200)
    expect((yield* Effect.promise(() => result.json())).data).toEqual([{ id: "modern-model" }])
    expect(requests[0]).toEqual({
      url: "https://api.openai.com/v1/models",
      bearer: "Bearer selected-fixture",
      redirect: "manual",
    })
    const rejected = yield* Effect.promise(() => discover({ baseURL: "https://example.invalid/v1" }))
    expect(rejected.status).toBe(400)
    expect((yield* Effect.promise(() => rejected.json())).field).toBe("configuration")
    expect(requests).toHaveLength(1)
    const auth = yield* Effect.promise(() => discover())
    expect((yield* Effect.promise(() => auth.json())).field).toBe("authentication")
    const redirect = yield* Effect.promise(() => discover())
    expect(redirect.status).toBe(400)
    expect(requests).toHaveLength(3)
  }).pipe(
    Effect.provideService(
      FetchHttpClient.Fetch,
      Object.assign(() => Promise.resolve(new Response(null, { status: 503 })), { preconnect: fetch.preconnect }),
    ),
  ),
)

it.live("rejects a configured non-OpenAI endpoint for ChatGPT token-sharing discovery", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("model-chatgpt-address-")))
    const requests: string[] = []
    const remote = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        requests.push(request.url)
        return Response.json({ models: [] })
      },
    })
    yield* Effect.addFinalizer(() => Effect.sync(() => remote.stop(true)))
    yield* Effect.promise(() => fs.writeFile(path.join(tmp.path, "opencode.json"), JSON.stringify({
      providers: { openai: { settings: { baseURL: `http://127.0.0.1:${remote.port}/v1` } } },
    })))
    const server = yield* serveRoutes({
      database: { path: ":memory:" },
      config: { directory: tmp.path },
      fs: { filewatcher: false },
      models: { fetch: false },
    })
    yield* server.pluginsLoaded(tmp.path)
    const post = (route: string, payload: object) =>
      server.fetch(new URL(`${route}?location%5Bdirectory%5D=${encodeURIComponent(tmp.path)}`, "http://opencode.local"), {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload),
      })
    const created = yield* Effect.promise(() => post("/api/credential", {
      id: "cred_selected", integrationID: "openai",
      value: { type: "oauth", methodID: "chatgpt-token-sharing", access: "fixture", refresh: "fixture", expires: Number.MAX_SAFE_INTEGER },
      activate: false,
    }))
    expect(created.status).toBe(200)
    const result = yield* Effect.promise(() =>
      post("/api/experimental/model/discover", { providerID: "openai", credentialID: "cred_selected" }),
    )
    expect((yield* Effect.promise(() => result.json())).field).toBe("configuration")
    expect(requests).toEqual([])
  }).pipe(
    Effect.provideService(
      FetchHttpClient.Fetch,
      Object.assign(() => Promise.resolve(new Response(null, { status: 503 })), { preconnect: fetch.preconnect }),
    ),
  ),
)

it.live("infers native DeepSeek and xAI discovery and uses the selected OAuth connection", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("model-native-provider-")))
    const seen: string[] = []
    const remote = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        seen.push(`${new URL(request.url).pathname} ${request.headers.get("authorization")}`)
        return Response.json({ data: [{ id: "native-model" }] })
      },
    })
    yield* Effect.addFinalizer(() => Effect.sync(() => remote.stop(true)))
    const address = `http://127.0.0.1:${remote.port}`
    yield* Effect.promise(() =>
      fs.writeFile(
        path.join(tmp.path, "opencode.json"),
        JSON.stringify({
          providers: {
            deepseek: { settings: { baseURL: `${address}/deepseek` } },
            xai: { settings: { baseURL: `${address}/xai` } },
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
    const post = (route: string, payload: object) =>
      server.fetch(
        new URL(`${route}?location%5Bdirectory%5D=${encodeURIComponent(tmp.path)}`, "http://opencode.local"),
        { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) },
      )
    for (const credential of [
      { id: "cred_deep", integrationID: "deepseek", value: { type: "key", key: "deep-key" }, activate: true },
      { id: "cred_xai_selected", integrationID: "xai", value: { type: "oauth", methodID: "device", access: "selected", refresh: "refresh", expires: Number.MAX_SAFE_INTEGER }, activate: false },
      { id: "cred_xai_active", integrationID: "xai", value: { type: "oauth", methodID: "device", access: "active", refresh: "refresh", expires: Number.MAX_SAFE_INTEGER }, activate: true },
    ]) {
      const created = yield* Effect.promise(() => post("/api/credential", credential))
      expect(created.status).toBe(200)
    }
    for (const [providerID, credentialID] of [["deepseek", "cred_deep"], ["xai", "cred_xai_selected"]]) {
      const discovered = yield* Effect.promise(() =>
        post("/api/experimental/model/discover", { providerID, credentialID }),
      )
      expect(discovered.status).toBe(200)
      expect((yield* Effect.promise(() => discovered.json())).data).toEqual([{ id: "native-model" }])
    }
    expect(seen).toEqual(["/deepseek/models Bearer deep-key", "/xai/models Bearer selected"])
  }),
)

it.live("discovers models for a catalog provider whose package lives on its models, not the provider (alibaba-cn)", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("model-catalog-provider-")))
    const seen: string[] = []
    const remote = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        seen.push(`${new URL(request.url).pathname} ${request.headers.get("authorization")}`)
        return Response.json({ data: [{ id: "qwen-plus" }] })
      },
    })
    yield* Effect.addFinalizer(() => Effect.sync(() => remote.stop(true)))
    const address = `http://127.0.0.1:${remote.port}/v1`
    // Only an endpoint is configured; the package/protocol must come from the catalog's models, as alibaba-cn
    // carries its sdk on each model rather than on the provider.
    yield* Effect.promise(() =>
      fs.writeFile(
        path.join(tmp.path, "opencode.json"),
        JSON.stringify({ providers: { "alibaba-cn": { settings: { baseURL: address } } } }),
      ),
    )
    const server = yield* serveRoutes({
      database: { path: ":memory:" },
      config: { directory: tmp.path },
      fs: { filewatcher: false },
      models: { fetch: false },
    })
    yield* server.pluginsLoaded(tmp.path)
    const post = (route: string, payload: object) =>
      server.fetch(
        new URL(`${route}?location%5Bdirectory%5D=${encodeURIComponent(tmp.path)}`, "http://opencode.local"),
        { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) },
      )
    const created = yield* Effect.promise(() =>
      post("/api/credential", {
        id: "cred_alibaba",
        integrationID: "alibaba-cn",
        value: { type: "key", key: "dash-secret" },
        activate: true,
      }),
    )
    expect(created.status).toBe(200)
    const discovered = yield* Effect.promise(() =>
      post("/api/experimental/model/discover", { providerID: "alibaba-cn", credentialID: "cred_alibaba" }),
    )
    expect(discovered.status).toBe(200)
    expect((yield* Effect.promise(() => discovered.json())).data).toEqual([{ id: "qwen-plus" }])
    expect(seen).toEqual(["/v1/models Bearer dash-secret"])
  }),
)

it.live("aihubmix: discovery and verification use the OpenAI protocol", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("model-aihubmix-")))
    const seen: string[] = []
    const remote = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(request) {
        const url = new URL(request.url)
        seen.push(`${request.method} ${url.pathname} ${request.headers.get("authorization")}`)
        if (url.pathname.endsWith("/chat/completions"))
          return Response.json({ choices: [{ message: { role: "assistant", content: "ok" }, finish_reason: "stop" }] })
        return Response.json({ data: [{ id: "deepseek-v4.1-flash-1214", object: "model" }] })
      },
    })
    yield* Effect.addFinalizer(() => Effect.sync(() => remote.stop(true)))
    // AIHubMix's catalog package is its own SDK, whose name carries no protocol; the OpenAI-compatible API must still
    // be inferred from it.
    yield* Effect.promise(() =>
      fs.writeFile(
        path.join(tmp.path, "opencode.json"),
        JSON.stringify({ providers: { aihubmix: { settings: { baseURL: `http://127.0.0.1:${remote.port}/v1` } } } }),
      ),
    )
    const server = yield* serveRoutes({
      database: { path: ":memory:" },
      config: { directory: tmp.path },
      fs: { filewatcher: false },
      models: { fetch: false },
    })
    yield* server.pluginsLoaded(tmp.path)
    const post = (route: string, payload: object) =>
      server.fetch(
        new URL(`${route}?location%5Bdirectory%5D=${encodeURIComponent(tmp.path)}`, "http://opencode.local"),
        { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) },
      )
    const created = yield* Effect.promise(() =>
      post("/api/credential", {
        id: "cred_aihubmix",
        integrationID: "aihubmix",
        value: { type: "key", key: "hub-secret" },
        activate: true,
      }),
    )
    expect(created.status).toBe(200)
    const discovered = yield* Effect.promise(() =>
      post("/api/experimental/model/discover", { providerID: "aihubmix", credentialID: "cred_aihubmix" }),
    )
    expect(discovered.status).toBe(200)
    expect((yield* Effect.promise(() => discovered.json())).data).toEqual([{ id: "deepseek-v4.1-flash-1214" }])
    const verified = yield* Effect.promise(() =>
      post("/api/experimental/model/verify", {
        providerID: "aihubmix",
        id: "deepseek-v4.1-flash-1214",
        credentialID: "cred_aihubmix",
      }),
    )
    expect(verified.status).toBe(200)
    expect((yield* Effect.promise(() => verified.json())).data).toEqual({ status: "ok" })
    expect(seen).toEqual(["GET /v1/models Bearer hub-secret", "POST /v1/chat/completions Bearer hub-secret"])
  }),
)

it.live("discovers and verifies Google models using an explicit env variable", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("model-google-env-")))
    const envVar = "OPENCODE_TEST_GEMINI_KEY"
    const previous = process.env[envVar]
    process.env[envVar] = "env-google-secret"
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        if (previous === undefined) delete process.env[envVar]
        else process.env[envVar] = previous
      }),
    )
    const seen: string[] = []
    const remote = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(request) {
        const url = new URL(request.url)
        seen.push(`${request.method} ${url.pathname} ${request.headers.get("x-goog-api-key")}`)
        if (url.pathname.endsWith(":generateContent"))
          return Response.json({ candidates: [{ content: { role: "model", parts: [{ text: "ok" }] } }] })
        return Response.json({
          models: [
            {
              name: "models/gemini-2.5-pro",
              displayName: "Gemini 2.5 Pro",
              inputTokenLimit: 1048576,
              outputTokenLimit: 65536,
              supportedGenerationMethods: ["generateContent"],
            },
          ],
        })
      },
    })
    yield* Effect.addFinalizer(() => Effect.sync(() => remote.stop(true)))
    yield* Effect.promise(() =>
      fs.writeFile(
        path.join(tmp.path, "opencode.json"),
        JSON.stringify({
          providers: { google: { settings: { baseURL: `http://127.0.0.1:${remote.port}/v1beta` } } },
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
    const post = (route: string, payload: object) =>
      server.fetch(
        new URL(`${route}?location%5Bdirectory%5D=${encodeURIComponent(tmp.path)}`, "http://opencode.local"),
        { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) },
      )
    const discovered = yield* Effect.promise(() =>
      post("/api/experimental/model/discover", { providerID: "google", env: envVar }),
    )
    expect(discovered.status).toBe(200)
    expect((yield* Effect.promise(() => discovered.json())).data).toEqual([
      { id: "gemini-2.5-pro", name: "Gemini 2.5 Pro", context: 1048576, output: 65536 },
    ])
    const verified = yield* Effect.promise(() =>
      post("/api/experimental/model/verify", { providerID: "google", id: "gemini-2.5-pro", env: envVar }),
    )
    expect(verified.status).toBe(200)
    expect((yield* Effect.promise(() => verified.json())).data).toEqual({ status: "ok" })
    expect(seen).toEqual([
      "GET /v1beta/models env-google-secret",
      "POST /v1beta/models/gemini-2.5-pro:generateContent env-google-secret",
    ])
    const missing = yield* Effect.promise(() =>
      post("/api/experimental/model/discover", { providerID: "google", env: "OPENCODE_TEST_UNSET_KEY" }),
    )
    expect(missing.status).toBe(400)
    expect(yield* Effect.promise(() => missing.json())).toMatchObject({
      kind: "model_discovery",
      field: "authentication",
    })
    const missingVerify = yield* Effect.promise(() =>
      post("/api/experimental/model/verify", {
        providerID: "google",
        id: "gemini-2.5-pro",
        env: "OPENCODE_TEST_UNSET_KEY",
      }),
    )
    expect(missingVerify.status).toBe(200)
    expect((yield* Effect.promise(() => missingVerify.json())).data).toEqual({ status: "authentication" })
  }),
)

it.live("discovers Google models using GOOGLE_GEMINI_BASE_URL (with and without /v1beta) and GEMINI_API_KEY", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("model-google-base-url-env-")))
    const prevBaseURL = process.env.GOOGLE_GEMINI_BASE_URL
    const prevKey = process.env.GEMINI_API_KEY
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        if (prevBaseURL === undefined) delete process.env.GOOGLE_GEMINI_BASE_URL
        else process.env.GOOGLE_GEMINI_BASE_URL = prevBaseURL
        if (prevKey === undefined) delete process.env.GEMINI_API_KEY
        else process.env.GEMINI_API_KEY = prevKey
      }),
    )
    const seen: string[] = []
    const remote = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        const url = new URL(request.url)
        seen.push(`${request.method} ${url.pathname} ${request.headers.get("x-goog-api-key")}`)
        if (request.method === "POST" && url.pathname === "/proxy/v1beta/models/gemini-2.5-flash:generateContent")
          return Response.json({ candidates: [{ content: { parts: [{ text: "ok" }] } }] })
        if (request.method === "POST" && url.pathname === "/explicit/v1beta/models/gemini-4-neon:generateContent")
          return Response.json({ candidates: [{ content: { parts: [{ text: "ok" }] } }] })
        if (url.pathname === "/proxy/v1beta/models")
          return Response.json({ models: [{ name: "models/gemini-2.5-flash", displayName: "Gemini 2.5 Flash" }] })
        if (url.pathname === "/proxy/models") return new Response(null, { status: 404 })
        return new Response(null, { status: 404 })
      },
    })
    yield* Effect.addFinalizer(() => Effect.sync(() => remote.stop(true)))
    yield* Effect.promise(() => fs.writeFile(path.join(tmp.path, "opencode.json"), JSON.stringify({
      providers: { google: { models: { "gemini-4-neon": { package: "@opencode/ai/providers/google", settings: { baseURL: `http://127.0.0.1:${remote.port}/explicit`, googleApiVersion: "v1beta" } } } } },
    })))
    process.env.GEMINI_API_KEY = "env-gemini-key"
    const server = yield* serveRoutes({
      database: { path: ":memory:" },
      config: { directory: tmp.path },
      fs: { filewatcher: false },
      models: { fetch: false },
    })
    yield* server.pluginsLoaded(tmp.path)
    const discover = () =>
      server.fetch(
        new URL(
          `/api/experimental/model/discover?location%5Bdirectory%5D=${encodeURIComponent(tmp.path)}`,
          "http://opencode.local",
        ),
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ providerID: "google", env: "GEMINI_API_KEY" }),
        },
      )

    process.env.GOOGLE_GEMINI_BASE_URL = `http://127.0.0.1:${remote.port}/proxy/v1beta`
    const withVersion = yield* Effect.promise(discover)
    expect(withVersion.status).toBe(200)
    expect((yield* Effect.promise(() => withVersion.json())).data).toEqual([
      { id: "gemini-2.5-flash", name: "Gemini 2.5 Flash" },
    ])
    const verified = yield* Effect.promise(() =>
      server.fetch(
        new URL(`/api/experimental/model/verify?location%5Bdirectory%5D=${encodeURIComponent(tmp.path)}`, "http://opencode.local"),
        { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ providerID: "google", id: "gemini-2.5-flash", env: "GEMINI_API_KEY" }) },
      ),
    )
    expect((yield* Effect.promise(() => verified.json())).data).toEqual({ status: "ok" })
    const explicit = yield* Effect.promise(() =>
      server.fetch(
        new URL(`/api/experimental/model/verify?location%5Bdirectory%5D=${encodeURIComponent(tmp.path)}`, "http://opencode.local"),
        { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ providerID: "google", id: "gemini-4-neon", env: "GEMINI_API_KEY" }) },
      ),
    )
    expect((yield* Effect.promise(() => explicit.json())).data).toEqual({ status: "ok" })

    process.env.GOOGLE_GEMINI_BASE_URL = `http://127.0.0.1:${remote.port}/proxy`
    const withoutVersion = yield* Effect.promise(discover)
    expect(withoutVersion.status).toBe(200)
    expect((yield* Effect.promise(() => withoutVersion.json())).data).toEqual([
      { id: "gemini-2.5-flash", name: "Gemini 2.5 Flash" },
    ])

    expect(seen).toEqual([
      "GET /proxy/v1beta/models env-gemini-key",
      "POST /proxy/v1beta/models/gemini-2.5-flash:generateContent env-gemini-key",
      "POST /explicit/v1beta/models/gemini-4-neon:generateContent env-gemini-key",
      "GET /proxy/models env-gemini-key",
      "GET /proxy/v1beta/models env-gemini-key",
    ])
  }),
)

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
