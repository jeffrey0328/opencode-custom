import type { ConfigEntry } from "@opencode/client/promise"
import { modelList } from "@/settings/providers/model-parameters"

export function hiddenOrRemoved(entries: readonly ConfigEntry[], key: { providerID: string; modelID: string }) {
  const list = modelList(entries)[key.providerID]

  return list !== undefined && (list[key.modelID] === undefined || list[key.modelID].visible === false)
}
