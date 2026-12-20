import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { displayName } from "@opencode/ui/project-avatar"
import { errorMessage } from "@/shell/layout/helpers"
import type { LocalProject } from "@/shell/state/layout"
import { showToast } from "@/shell/notifications/toast"

export function useRevealProject() {
  const language = useLanguage()
  const platform = usePlatform()
  const servers = useServers()

  const available = (conn?: ServerConnection.Any) =>
    platform.platform === "desktop" && !!platform.revealPath && !!conn && servers.local(conn)

  const canOpenDirectory = (conn?: ServerConnection.Any) =>
    platform.platform === "desktop" && !!platform.openPath && !!conn && servers.local(conn)

  const openDirectory = (conn: ServerConnection.Any | undefined, directory: string) => {
    if (!platform.openPath || !directory || !canOpenDirectory(conn)) return
    void platform.openPath(directory).catch((cause: unknown) =>
      showToast({
        title: language.t("common.requestFailed"),
        description: errorMessage(cause, language.t("common.requestFailed")),
      }),
    )
  }

  const revealDirectory = (conn: ServerConnection.Any | undefined, directory: string, name: string) => {
    if (!platform.revealPath || !directory || !available(conn)) return
    void platform
      .revealPath(directory)
      .then((revealed) => {
        if (revealed) return
        showToast({
          variant: "error",
          title: language.t("home.project.missing.title"),
          description: language.t("home.project.missing.description", { name }),
        })
      })
      .catch((cause: unknown) =>
        showToast({
          title: language.t("common.requestFailed"),
          description: errorMessage(cause, language.t("common.requestFailed")),
        }),
      )
  }

  return {
    available,
    canOpenDirectory,
    openDirectory,
    revealDirectory,
    reveal(conn: ServerConnection.Any, project: LocalProject) {
      revealDirectory(conn, project.worktree, displayName(project))
    },
  }
}
