import { expect, test } from "bun:test"
import type { IntegrationInfo } from "@opencode/client/promise"
import { presetIntegrations } from "./preset-integrations"

const key = { type: "key", label: "API key" } as const

const oauth = { type: "oauth", id: "device", label: "Sign in" } as const

const env = { type: "env" as const, names: ["API_KEY"] }

const integration = (
  input: Partial<IntegrationInfo> & Pick<IntegrationInfo, "id" | "name">,
): IntegrationInfo => ({
  methods: [],
  connections: [],
  ...input,
})

test("preset list keeps login-only providers and saved credentials, and excludes environment-only and MCP entries", () => {
  const result = presetIntegrations(
    [
      integration({ id: "github-copilot", name: "GitHub Copilot", methods: [oauth] }),
      integration({
        id: "claude-agent",
        name: "Claude Agent",
        methods: [{ type: "external", id: "claude-login", label: "Claude Code login" }],
      }),
      integration({ id: "openai", name: "OpenAI", methods: [oauth, key] }),
      integration({
        id: "saved",
        name: "Saved",
        connections: [{ type: "credential", id: "cred_1", label: "Work", method: "oauth" }],
      }),
      integration({
        id: "env-only",
        name: "Env Only",
        methods: [env],
        connections: [{ type: "env", name: "API_KEY" }],
      }),
      integration({ id: "mcp-server", name: "MCP Server", methods: [key], metadata: { source: "mcp" } }),
      integration({ id: "opencode-go", name: "OpenCode Go", methods: [oauth] }),
      integration({ id: "google-ai-plan", name: "Google AI Ultra plan", methods: [oauth] }),
    ],
    "",
  )

  expect(result.map((item) => item.id)).toEqual(["claude-agent", "github-copilot", "openai", "saved"])
})

test("OpenCode Go appears only once it has a connection, and search narrows by name or id", () => {
  const entries = [
    integration({ id: "alpha", name: "Alpha AI", methods: [oauth] }),
    integration({
      id: "opencode-go",
      name: "OpenCode Go",
      methods: [key],
      connections: [{ type: "credential", id: "cred_go", label: "Go", method: "key" }],
    }),
    integration({ id: "zeta", name: "Zeta", methods: [key] }),
  ]

  expect(presetIntegrations(entries, "").map((item) => item.id)).toEqual(["alpha", "opencode-go", "zeta"])
  expect(presetIntegrations(entries, "GAMMA").map((item) => item.id)).toEqual([])
  expect(presetIntegrations(entries, "GO").map((item) => item.id)).toEqual(["opencode-go"])
  expect(presetIntegrations(entries, "zeta").map((item) => item.id)).toEqual(["zeta"])
})
