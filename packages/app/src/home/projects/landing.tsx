import { Button } from "@opencode/ui/button"
import { displayName } from "@opencode/ui/project-avatar"
import { uuid } from "@opencode/util/uuid"
import { Navigate, useLocation } from "@solidjs/router"
import { createEffect, onCleanup, Show, untrack } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useConversations } from "@/shell/conversations"
import { CollapsedDeviceBreadcrumb } from "@/shell/conversation-device"
import { DesktopBrand } from "@/runtime/platform/brand-splash"
import { SessionPanelFrame, SessionRouteFrame } from "@/session/session-frame"
import { tabHref, useTabs } from "@/shell/tabs/tabs"
import type { LayoutRoute } from "@/shell/state/layout"
import { useProjectBrowser } from "./browse"
import { useProjectStart } from "./start"

export function ProjectLanding(props: { startDraft?: boolean }) {
  const tabs = useTabs()

  const location = useLocation<{ source?: LayoutRoute; homeServer?: ServerConnection.Key }>()

  return (
    <Show when={tabs.restoreReady()}>
      {(_) => {
        // Restore once. Opening a tab from this screen already handles navigation.
        const tab = untrack(() => !location.state?.homeServer && tabs.restoreTab(location.state?.source))

        if (tab) return <Navigate href={tabHref(tab)} />

        return props.startDraft ? <DesktopLanding /> : <EmptyProjects />
      }}
    </Show>
  )
}

function DesktopLanding() {
  const model = useConversations()!
  const language = useLanguage()
  const tabs = useTabs()
  const action = useProjectStart()
  const draftID = uuid()

  const open = (directory: string, selected = false) => {
    const server = model.server()

    if (!server) return false

    if (selected) {
      model.reopen(server, directory)
      model.ctx()?.projects.touch(directory)
    }

    void tabs.newDraft({ server, directory, draftID, home: true })

    return true
  }

  let openedHome = false
  const mounted = new AbortController()
  onCleanup(() => mounted.abort())

  createEffect(() => {
    const target = action.target()

    if (target.type === "new" && target.project) {
      const worktree = target.project.worktree

      return untrack(() => open(worktree))
    }

    if (target.type !== "add" && target.type !== "new") return

    const ctx = model.ctx()

    // Only a settled project list can name the project Home opens; until then the brand covers the wait.
    if (!ctx?.projects.settled() || openedHome || !model.server()) return

    // Home always opens a draft: in the first project the server offers, or, when it has none, with no project.
    const project = ctx.projects.offered()[0]

    openedHome = true

    if (project) return untrack(() => open(project.worktree, true))

    untrack(() => {
      void ctx.unassigned.draft((directory) => {
        // First-launch onboarding, or the reader, may have left Home while the folder was prepared.
        if (!mounted.signal.aborted) open(directory)
      })
    })
  })

  return (
    <>
      <h1 class="conversation-caption self-stretch" data-tauri-drag-region>
        <span class="conversation-caption-line">
          <CollapsedDeviceBreadcrumb />
          <span class="conversation-topic">{language.t("desktop.home")}</span>
        </span>
      </h1>
      <div class="desktop-welcome" data-scrollable>
        <div class="desktop-draft">
          <DesktopBrand />
          <Show when={action.target().type === "reconnect"}>
            <Button class="self-center" variant="ghost-muted" onClick={() => action.start(draftID)}>
              {language.t("project.start.reconnect")}
            </Button>
          </Show>
        </div>
      </div>
    </>
  )
}

function EmptyProjects() {
  const language = useLanguage()

  const servers = useServers()

  const browse = useProjectBrowser()

  const action = useProjectStart()

  return (
    <SessionRouteFrame padded>
      <SessionPanelFrame raised>
        <div class="m-auto flex max-w-full flex-col items-center gap-3 px-6 text-center">
          <Button
            size="large"
            variant="neutral"
            disabled={action.target().type === "loading"}
            onClick={() => action.start(uuid())}
          >
            {language.t(startLabels[action.target().type])}
          </Button>
          <div class="max-w-full break-words text-13-regular text-v2-text-text-muted">
            <Show when={action.target().project}>
              {(project) => (
                <>
                  <bdi>{displayName(project())}</bdi>
                  <span aria-hidden="true"> · </span>
                </>
              )}
            </Show>
            <Show when={action.target().connection}>{(conn) => <bdi>{servers.label(conn())}</bdi>}</Show>
          </div>
          <Button variant="ghost-muted" onClick={() => browse()}>
            {language.t("project.browse.title")}
          </Button>
        </div>
      </SessionPanelFrame>
    </SessionRouteFrame>
  )
}

const startLabels = {
  loading: "common.loading",
  new: "command.session.new",
  add: "session.new.project.add",
  reconnect: "project.start.reconnect",
} as const
