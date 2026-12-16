// Standalone demo backend for the 2.6.1 subscription re-login recording.
// Serves the fictional "Acme" subscription connection on http://127.0.0.1:4099 so the app dev server can be
// recorded against it without touching the user's server, trial copy, or any real service.
//
// Run:  bun mock-backend.ts
// The app fixture page targets it: http://127.0.0.1:4444/e2e/utils/windows-menu.html?server=http://127.0.0.1:4099&locale=zh
//
// The story: the subscription credential expired, so fetching models fails with an authentication error.
// Re-login signs in through the mock OAuth device flow; completing it adds `cred_new`, and the app hands the
// saved branch over to it, removes `cred_old`, and refetches successfully.

const PORT = Number(process.env.DEMO_PORT ?? 4099)

const PROVIDER_ID = "acme"
const BASE_URL = "https://acme.example.test/v1"
const OLD_CREDENTIAL = "cred_old"
const NEW_CREDENTIAL = "cred_new"
const CONNECTION_LABEL = "工作"
const MODEL_ID = "demo-model"

type Branch = {
  list: Record<string, { visible: boolean; parameters?: Record<string, unknown> }>
  models: Record<string, unknown>
  base_url?: string
}

const state = {
  // The OAuth attempt completes a few seconds after it starts, like a person finishing it in the browser.
  completed: false,
  // The old credential is removed once the handover lands.
  removed: false,
  attempts: new Map<string, number>(),
}

const oldBranch: Branch = {
  list: { [MODEL_ID]: { visible: true, parameters: { context: 32768 } } },
  models: { [MODEL_ID]: { name: "演示模型", limit: { context: 32768 } } },
  base_url: BASE_URL,
}

// One fictional project, so the home page and the tab bar have a workspace to show.
const T0 = 1700000000000

const demoProject = () => ({
  id: "proj_demo",
  directory: "/home/test/.blackbean",
  worktree: "/home/test/.blackbean",
  canonical: "/home/test/.blackbean",
  name: "黑豆演示",
  vcs: "git",
  time: { created: T0, updated: T0, active: T0 },
  sandboxes: [],
})

const definition = {
  name: "Acme",
  package: "@ai-sdk/openai-compatible",
  settings: { baseURL: BASE_URL },
  models: { [MODEL_ID]: { name: "演示模型", limit: { context: 64000 } } },
}

// The connection branches by credential; the handover writes the new one.
const branches = new Map<string, Map<string, Branch>>([[OLD_CREDENTIAL, new Map([[PROVIDER_ID, oldBranch]])]])

// Discovery fails while the old credential's refresh fails, and succeeds for the replacement credential.
const discoverFails = (payload: { credentialID?: string }) => payload.credentialID === OLD_CREDENTIAL

const connections = () => [
  ...(state.completed ? [{ type: "credential", id: NEW_CREDENTIAL, label: CONNECTION_LABEL, method: "oauth" }] : []),
  ...(state.removed ? [] : [{ type: "credential", id: OLD_CREDENTIAL, label: CONNECTION_LABEL, method: "oauth" }]),
]

const activeCredential = () => connections()[0]?.id

const documents = () => {
  const active = activeCredential()
  const scoped = active ? (branches.get(active)?.get(PROVIDER_ID) ?? undefined) : undefined
  const provider = scoped
    ? { ...definition, models: scoped.models, settings: { ...definition.settings, baseURL: scoped.base_url ?? BASE_URL } }
    : definition

  return [
    {
      type: "document",
      path: "/home/test/.blackbean/opencode.jsonc",
      info: {
        providers: { [PROVIDER_ID]: provider },
        experimental: {
          model_list: {},
          connection_models: Object.fromEntries(
            [...branches].map(([credential, providers]) => [credential, Object.fromEntries(providers)]),
          ),
        },
      },
    },
    { type: "directory", path: "/home/test/.blackbean", experimental: { global: true } },
  ]
}

const modelCatalog = () => ({
  id: PROVIDER_ID,
  name: "Acme",
  models: {
    [MODEL_ID]: {
      id: MODEL_ID,
      name: "演示模型",
      cost: { input: 0, output: 0 },
      limit: { context: 32768 },
    },
  },
})

const providers = () => [
  {
    id: PROVIDER_ID,
    name: "Acme",
    canonical: undefined,
    integrationID: undefined,
    package: PROVIDER_ID,
    activation: "enabled",
  },
]

const models = () =>
  Object.values(modelCatalog().models).map((model) => ({
    id: model.id,
    modelID: model.id,
    providerID: PROVIDER_ID,
    name: model.name,
    capabilities: { tools: true, input: ["text"], output: ["text"] },
    variants: [],
    time: { released: Date.now() },
    cost: [{ input: 0, output: 0, cache: { read: 0, write: 0 } }],
    status: "active",
    enabled: true,
    limit: { context: model.limit?.context ?? 200_000, output: 32_000 },
  }))

const integration = () => ({
  id: PROVIDER_ID,
  name: "Acme",
  methods: [{ id: "device", type: "oauth", label: "Sign in" }],
  connections: connections(),
})

// The handover patch writes the new credential's branch the way the server folds a connection patch.
const applyConfigUpdate = (payload: unknown) => {
  if (!isRecord(payload)) return
  const experimental = isRecord(payload.experimental) ? payload.experimental : undefined
  const providersPatch = isRecord(payload.providers) ? payload.providers : undefined
  const credential = experimental?.model_credential

  if (typeof credential !== "string") return

  const entries = branches.get(credential) ?? new Map()
  branches.set(credential, entries)

  for (const id of [...new Set([...Object.keys(isRecord(experimental?.model_list) ? experimental.model_list : {}), ...Object.keys(providersPatch ?? {})])]) {
    const previous = entries.get(id)
    const patch = providersPatch?.[id]
    const patchModels = isRecord(patch) && isRecord(patch.models) ? patch.models : undefined
    const list = isRecord(experimental?.model_list) && isRecord(experimental.model_list[id]) ? experimental.model_list[id] : undefined
    const baseUrl =
      typeof experimental?.model_base_url === "string" ? experimental.model_base_url : previous?.base_url

    entries.set(id, {
      list: { ...(previous?.list ?? {}), ...(isRecord(list) ? list : {}) },
      models: patchModels ?? previous?.models ?? {},
      base_url: baseUrl,
    })
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

// The client's data store indexes every list response by the location it answers for, so each response echoes
// the requested directory.
const reqLocation = (url: URL) => ({ directory: url.searchParams.get("location[directory]") ?? "/home/test/.blackbean" })

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...cors } })

const noContent = () => new Response(null, { status: 204, headers: cors })

// The app dev server on 4444 talks to this backend cross-origin.
const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, PATCH, DELETE, OPTIONS",
  "access-control-allow-headers": "*",
}

const server = Bun.serve({
  port: PORT,
  // The event stream holds a request open indefinitely.
  idleTimeout: 0,
  fetch(request) {
    try {
      return handle(request)
    } catch (error) {
      console.log(`[demo] handler error: ${error}`)
      return json({ _tag: "MockInternal", message: String(error) }, 500)
    }
  },
})

function handle(request: Request) {
    const url = new URL(request.url)
    const path = url.pathname
    const method = request.method

    console.log(`[demo] ${method} ${path}${url.search}`)

    if (method === "OPTIONS") return new Response(null, { status: 204, headers: cors })

    if (path === "/api/info")
      return json({ version: "2.0.0", pid: 1, hostname: "demo", urls: [], paths: { tmp: "/tmp/opencode" } })

    if (path === "/api/event" && method === "GET") {
      const encoder = new TextEncoder()
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ id: "evt_demo_connected", type: "server.connected", data: {} })}\n\n`))
          const keepalive = setInterval(() => controller.enqueue(encoder.encode(": keepalive\n\n")), 15_000)
          request.signal.addEventListener("abort", () => {
            clearInterval(keepalive)
            controller.close()
          })
        },
      })
      return new Response(body, { headers: { "content-type": "text/event-stream", "cache-control": "no-cache", ...cors } })
    }

    if (path === "/api/config" && method === "GET") return json(documents())

    if (path === "/api/provider" && method === "GET") return json({ location: reqLocation(url), data: providers() })
    if (path === "/api/model" && method === "GET") return json({ location: reqLocation(url), data: models() })
    if (path === "/api/model/default" && method === "GET") return json({ location: reqLocation(url), data: null })

    if (path === "/api/integration" && method === "GET") return json({ location: reqLocation(url), data: [integration()] })

    if (path === `/api/integration/${PROVIDER_ID}` && method === "GET") return json({ location: reqLocation(url), data: integration() })

    if (path === `/api/integration/${PROVIDER_ID}/connect/oauth` && method === "POST") {
      const attemptID = `con_demo_${state.attempts.size + 1}`
      const created = Date.now()
      state.attempts.set(attemptID, created)
      return json({
        location: reqLocation(url),
        data: {
          attemptID,
          url: "https://auth.example.test/device?user_code=ACME-1234",
          instructions: "",
          mode: "auto",
          time: { created, expires: created + 600_000 },
        },
      })
    }

    const oauthStatus = path.match(/^\/api\/integration\/acme\/connect\/oauth\/([^/]+)$/)

    if (oauthStatus && method === "GET") {
      const created = state.attempts.get(oauthStatus[1])
      if (created === undefined) return json({ _tag: "MockNotFound", message: "OAuth attempt not found" }, 404)

      // The sign-in completes 2.5 seconds after it starts: the fresh credential exists and works.
      if (!state.completed && Date.now() - created > 2500) state.completed = true

      return json({ location: reqLocation(url), data: { status: state.completed ? "complete" : "pending", time: { created, expires: created + 600_000 } } })
    }

    if (oauthStatus && method === "DELETE") return noContent()

    if (path === "/api/experimental/model/discover" && method === "POST") {
      return request.json().then((payload) => {
        const body = isRecord(payload) ? payload : {}

        // The old credential's refresh fails, so discovery names authentication; the replacement discovers normally.
        if (discoverFails({ credentialID: typeof body.credentialID === "string" ? body.credentialID : undefined }))
          return json(
            {
              _tag: "InvalidRequestError",
              message: "The selected credential is not available for this provider.",
              kind: "model_discovery",
              field: "authentication",
            },
            400,
          )

        return json({ location: reqLocation(url), data: [{ id: MODEL_ID, name: "演示模型", context: 32768 }] })
      })
    }

    if (path === "/api/experimental/model/verify" && method === "POST") return json({ location: reqLocation(url), data: { status: "ok" } })
    if (path === "/api/experimental/model/suggest" && method === "POST") return json({ location: reqLocation(url), data: { id: "demo-model" } })

    if (path === "/api/experimental/config" && method === "PATCH") {
      return request.json().then((payload) => {
        applyConfigUpdate(payload)
        return noContent()
      })
    }

    const credential = path.match(/^\/api\/credential\/([^/]+)$/)

    if (credential && method === "PATCH") return noContent()
    if (credential && method === "DELETE") {
      state.removed = credential[1] === OLD_CREDENTIAL || state.removed
      return noContent()
    }

    if (path === `/api/credential/${NEW_CREDENTIAL}/activate` && method === "POST") return noContent()

    if (path === "/api/project" && method === "GET") return json([demoProject()])
    if (path === "/api/session" && method === "GET") return json({ data: [] })
    if (path === "/api/session/active" && method === "GET") return json({ data: {} })
    if (path === "/api/experimental/automation" && method === "GET") return json({ data: [] })
    if (path === "/api/worktree" && method === "GET") return json([])
    if (path === "/api/experimental/flag" && method === "GET") return json({ location: reqLocation(url), data: {} })
    if (path === "/api/experimental/usage/limits" && method === "GET") return json({ location: reqLocation(url), data: null })
    if (path === "/api/experimental/job" && method === "GET") return json({ data: [] })
    if (path === "/api/command" && method === "GET") return json({ location: reqLocation(url), data: [] })
    if (path === "/api/skill" && method === "GET") return json({ location: reqLocation(url), data: [] })
    if (path === "/api/plugin" && method === "GET") return json({ location: reqLocation(url), data: [] })
    if (path === "/api/mcp" && method === "GET") return json({ location: reqLocation(url), data: [] })
    if (path === "/api/agent" && method === "GET") return json({ location: reqLocation(url), data: [{ id: "build", name: "Build", mode: "primary", hidden: false, request: { settings: {}, headers: {}, body: {} }, permissions: [] }] })
    if (path === "/api/shell" && method === "GET") return json({ location: reqLocation(url), data: [] })
    if (path === "/api/websearch/provider" && method === "GET") return json({ location: reqLocation(url), data: [] })
    if (path === "/api/location" && method === "GET") {
      const directory = url.searchParams.get("location[directory]") || "/home/test/.blackbean"

      return json({ directory, project: { id: "proj_demo", directory, canonical: directory } })
    }
    if (path === "/api/config/shell" && method === "GET") return json([])
    if (path === "/api/vcs" && method === "GET")
      return json({ location: reqLocation(url), data: { branch: { current: "main", default: "main" } } })

    console.log(`[demo] unhandled ${method} ${path}`)
    return json({ _tag: "MockUnsupported", message: `Unhandled ${method} ${path}` }, 501)
}

console.log(`[demo] mock backend on http://127.0.0.1:${server.port}`)