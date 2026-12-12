import type { SessionInfo } from "@opencode/client/promise"
import { createMemo, type Accessor } from "solid-js"
import { ServerConnection } from "@/runtime/server/registry"
import { useGlobal, type ServerCtx } from "@/runtime/server/runtime"
import { projectSettingsKey, useSettings } from "@/settings/model"
import { needsUser } from "./auto-approve-machine"
import { sessionTreeIDs } from "./session-request-tree"

type Settings = ReturnType<typeof useSettings>

/** How many permission requests and questions a conversation's family is waiting on you for. */
export function sessionPendingCount(ctx: ServerCtx, settings: Settings, sessionID: string, snapshot?: SessionInfo) {
  const data = ctx.data
  const projectID = data.session.get(sessionID)?.projectID ?? snapshot?.projectID
  const autoApprove = settings.permissions.autoApproves(projectSettingsKey(ctx.sdk.scope, projectID))
  const ids = sessionTreeIDs(data.session.list(), sessionID)

  const permissions = ids
    .flatMap((id) => data.session.permission.list(id) ?? [])
    .filter((item) => needsUser(ctx.autoApprove.state(item.id), autoApprove && item.metadata?.required !== true))

  const forms = ids
    .flatMap((id) => data.session.form.list(id) ?? [])
    .filter((item) => {
      const kind = item.metadata?.kind

      return kind === "question" || kind === "websearch.provider" || kind === "mcp-elicitation"
    })

  return permissions.length + forms.length
}

/** How many requests wait on you across a device's loaded conversations. */
export function serverPendingCount(ctx: ServerCtx, settings: Settings) {
  return ctx.data.session
    .list()
    .filter((session) => !session.parentID)
    .reduce((total, session) => total + sessionPendingCount(ctx, settings, session.id, session), 0)
}

export function useSessionPendingCount(input: {
  server: Accessor<ServerConnection.Key>
  sessionID: Accessor<string>
  snapshot?: Accessor<SessionInfo | undefined>
}) {
  const global = useGlobal()
  const settings = useSettings()

  return createMemo(() => {
    const ctx = global.serverCtx(input.server())

    if (!ctx) return 0

    return sessionPendingCount(ctx, settings, input.sessionID(), input.snapshot?.())
  })
}

export function useServerPendingCount(server: Accessor<ServerConnection.Key>) {
  const global = useGlobal()
  const settings = useSettings()

  return createMemo(() => {
    const ctx = global.serverCtx(server())

    if (!ctx) return 0

    return serverPendingCount(ctx, settings)
  })
}
