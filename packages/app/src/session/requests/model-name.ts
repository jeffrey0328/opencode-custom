import type { SessionInfo } from "@opencode/client/promise"
import type { Data } from "@opencode/client/solid"

/** The name of the model a conversation runs on, or undefined while the device's model list has not loaded. */
export function sessionModelName(data: Data, session: SessionInfo) {
  const ref = session.model

  if (!ref) return

  const models = data.location.model.list({ directory: session.location.directory })

  return models?.find((model) => model.id === ref.id && model.providerID === ref.providerID)?.name
}
