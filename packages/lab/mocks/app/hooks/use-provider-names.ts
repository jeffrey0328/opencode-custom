import { useServer } from "@/runtime/server/current"
import { useProviderNames } from "../../../../app/src/providers/names"

export { useLabProviderNames as useProviderNames }

// Display names read the global provider-name store, which only exists behind the real server's GlobalProvider.
// A Lab page has no connected server, so it answers with the fallback names instead of the global store.
function useLabProviderNames() {
  const server = useServer()

  if ("sdk" in server.ctx) return useProviderNames()

  return {
    alias: () => undefined,
    label: (_id: string, fallback: string) => fallback,
    save() {},
  }
}