import type { IntegrationInfo } from "@opencode/client/promise"
import { createSignal, Show } from "solid-js"
import { createLabFetch, DialogLabRuntime, LAB_DIRECTORY } from "@/lab/dialog-runtime"
import { PresetProviderForm } from "./preset-form"

const openai: IntegrationInfo = {
  id: "openai",
  name: "OpenAI",
  methods: [
    { type: "oauth", id: "chatgpt-browser", label: "Codex browser (legacy)" },
    { type: "oauth", id: "chatgpt-headless", label: "Codex device code (legacy)" },
    { type: "oauth", id: "chatgpt-token-sharing", label: "Sign in with ChatGPT" },
    { type: "key", label: "API key" },
  ],
  connections: [],
}

const copilot: IntegrationInfo = {
  id: "github-copilot",
  name: "GitHub Copilot",
  methods: [{ type: "oauth", id: "device", label: "Sign in with GitHub" }],
  connections: [],
}

const openrouter: IntegrationInfo = {
  id: "openrouter",
  name: "OpenRouter",
  methods: [{ type: "key", label: "API key" }],
  connections: [],
}

const google: IntegrationInfo = {
  id: "google",
  name: "Google",
  methods: [
    { type: "key", label: "API key" },
    { type: "env", names: ["GEMINI_API_KEY", "GOOGLE_GENERATIVE_AI_API_KEY"] },
  ],
  connections: [],
}

const googleAiPlan: IntegrationInfo = {
  id: "google-ai-plan",
  name: "Google AI Ultra plan",
  methods: [{ type: "oauth", id: "google", label: "Sign in with Google (AI Ultra)" }],
  connections: [],
}

function PresetLab(props: { providerID: string; integrations: IntegrationInfo[]; completeSignIn?: boolean }) {
  const [open, setOpen] = createSignal(true)
  const [events, setEvents] = createSignal<string[]>([])
  const [cancelled, setCancelled] = createSignal<string[]>([])
  const base = createLabFetch(props.integrations)

  // SAFETY: The result always resolves to a Response, matching the fetch signature the fixture expects.
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : undefined
    const url = new URL(request ? request.url : String(input), "http://localhost:0")
    const method = (init?.method ?? request?.method ?? "GET").toUpperCase()

    if (method === "DELETE" && url.pathname.includes("/connect/oauth/"))
      setCancelled((current) => [...current, url.pathname])

    const response = await base(input, init)

    if (
      props.completeSignIn &&
      method === "GET" &&
      /^\/api\/integration\/[^/]+\/connect\/oauth\/[^/]+$/.test(url.pathname)
    ) {
      // SAFETY: The fixture answers the OAuth status endpoint with this envelope, and only its status changes here.
      const body = (await response.clone().json()) as {
        location: unknown
        data: { status: string; time: { created: number; expires: number } }
      }

      const headers = new Headers(response.headers)
      headers.set("content-type", "application/json")

      return new Response(JSON.stringify({ ...body, data: { ...body.data, status: "complete" } }), {
        status: response.status,
        headers,
      })
    }

    return response
  }) as typeof fetch

  const record = (event: string) => setEvents((current) => [...current, event])

  return (
    <DialogLabRuntime fetch={fetchImpl}>
      <div style={{ width: "min(100%, 560px)", padding: "16px" }}>
        <Show when={open()}>
          <PresetProviderForm
            directory={LAB_DIRECTORY}
            providerID={props.providerID}
            onCancel={() => {
              record("cancelled")
              setOpen(false)
            }}
            onConnected={(providerID) => record(`connected:${providerID}`)}
          />
        </Show>
        <div data-testid="preset-events">{events().join("\n")}</div>
        <div data-testid="preset-oauth-cancelled">{cancelled().join("\n")}</div>
      </div>
    </DialogLabRuntime>
  )
}

export default {
  title: "App/Settings/Add provider preset",
  id: "app-settings-preset-provider",
}

export const LoginAndKey = {
  render: () => <PresetLab providerID="openai" integrations={[openai]} />,
}

export const CompleteSignIn = {
  render: () => <PresetLab providerID="openai" integrations={[openai]} completeSignIn />,
}

export const LoginOnly = {
  render: () => <PresetLab providerID="github-copilot" integrations={[copilot]} />,
}

export const KeyOnly = {
  render: () => <PresetLab providerID="openrouter" integrations={[openrouter]} />,
}

export const GoogleMerged = {
  render: () => <PresetLab providerID="google" integrations={[google, googleAiPlan]} completeSignIn />,
}
