import { createEffect } from "solid-js"
import { createStore } from "solid-js/store"
import { setNoProjectLocation } from "@opencode/ui/project-avatar"
import { useLanguage } from "@/runtime/i18n/language"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"

// Teaches every name derived from a location that the no-project folder reads as the localized label.
// Each server's folder is asked for once, when that server holds a conversation with no project.
export function NoProjectLocationSync() {
  const language = useLanguage()
  const global = useGlobal()
  const servers = useServers()
  const [folders, setFolder] = createStore<Record<string, string>>({})

  createEffect(() => {
    servers.visible.forEach((conn) => {
      const key = ServerConnection.key(conn)
      const ctx = global.serverCtx(key)

      if (!ctx || folders[key]) return

      if (!ctx.data.session.list().some((session) => session.projectID === "global")) return

      void ctx.sdk.api.experimental.project.unassigned().then(({ directory }) => setFolder(key, directory))
    })
  })

  createEffect(() => {
    setNoProjectLocation({ directories: Object.values(folders), label: language.t("sidebar.view.project.none") })
  })

  return null
}
