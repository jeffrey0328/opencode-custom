import { createEffect } from "solid-js"
import { setNoProjectLocation } from "@opencode/ui/project-avatar"
import { useLanguage } from "@/runtime/i18n/language"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"

// Teaches every name derived from a location that the no-project folders read as the localized label.
export function NoProjectLocationSync() {
  const language = useLanguage()
  const global = useGlobal()
  const servers = useServers()

  createEffect(() => {
    setNoProjectLocation({
      roots: servers.visible.flatMap(
        (conn) => global.serverCtx(ServerConnection.key(conn))?.unassigned.roots() ?? [],
      ),
      label: language.t("sidebar.view.project.none"),
    })
  })

  return null
}
