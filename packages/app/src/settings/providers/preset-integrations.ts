import type { IntegrationInfo } from "@opencode/client/promise"
import { connectMethods } from "@/providers/connect/machine"
import { providerAccounts } from "./accounts"

/**
 * The presets a person can add, read from the server's integration list so a provider the catalog gains appears here
 * without a change to this page. A preset qualifies when it has a method to connect with (sign-in or API key) or a
 * saved credential; environment-only entries and MCP servers stay out. OpenCode Go connects through OpenCode, so it
 * is only listed for people who already saved a Go connection.
 */
export function presetIntegrations(integrations: readonly IntegrationInfo[], query: string) {
  const search = query.trim().toLowerCase()

  return integrations
    .filter((item) => item.metadata?.source !== "mcp")
    .filter((item) => item.id !== "google-ai-plan")
    .filter((item) => item.id !== "opencode-go" || item.connections.length > 0)
    .filter((item) => connectMethods(item).length > 0 || providerAccounts(item).length > 0)
    .filter((item) => !search || `${item.id} ${item.name}`.toLowerCase().includes(search))
    .toSorted((a, b) => a.name.localeCompare(b.name))
}
