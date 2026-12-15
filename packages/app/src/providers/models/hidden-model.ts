import type { ConfigEntry } from "@opencode/client/promise"
import { modelList } from "@/settings/providers/model-parameters"

export function explicitlyHidden(entries: readonly ConfigEntry[], key: { providerID: string; modelID: string }) {
  return modelList(entries)[key.providerID]?.[key.modelID]?.visible === false
}
