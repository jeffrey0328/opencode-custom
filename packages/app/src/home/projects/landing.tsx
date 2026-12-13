import { Button } from "@opencode/ui/button"
import { Icon } from "@opencode/ui/icon"
import { Menu } from "@opencode/ui/menu"
import { MenuScroll } from "@opencode/ui/menu-scroll"
import { displayName } from "@opencode/ui/project-avatar"
import { uuid } from "@opencode/util/uuid"
import { Navigate, useLocation } from "@solidjs/router"
import { createEffect, For, Show, untrack } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useConversations } from "@/shell/conversations"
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

    if (!server) return

    if (selected) {
      model.reopen(server, directory)
      model.ctx()?.projects.touch(directory)
    }

    void tabs.newDraft({ server, directory, draftID, home: true })
  }

  let openedHome = false

  createEffect(() => {
    const target = action.target()

    if (target.type === "new") untrack(() => open(target.project.worktree))

    if (target.type !== "add") return

    // "No projects" means the server answered with none, never that the answer has not arrived. Reading the raw project
    // store and the query's settled state is non-suspending, so first paint cannot turn a still-loading list into a
    // draft that cannot load anything.
    const ctx = model.ctx()

    if (!ctx?.sync.project.ready() || ctx.sync.data.project.length) return

    if (openedHome || !model.server()) return

    // A draft without a directory has no agent or model to show. With no project to open, ask the server for the
    // directory it runs in and start there, so the composer is usable before the user has picked a project.
    openedHome = true
    untrack(() => {
      void ctx.sdk.api.location
        .get()
        .then((location) => open(location.directory))
        .catch((error) => console.error("[home] could not open the home draft", error))
    })
  })

  return (
    <>
    <h1 class="conversation-caption self-stretch" data-tauri-drag-region>{language.t("desktop.home")}</h1>
    <div class="desktop-welcome" data-scrollable>
      <div class="desktop-draft">
        <DesktopBrand />
        <Show when={action.target().type === "add"} fallback={
          <Button class="self-center" variant="ghost-muted" disabled={action.target().type !== "reconnect"}
            onClick={() => action.start(draftID)}>
            {language.t(action.target().type === "reconnect" ? "project.start.reconnect" : "common.loading")}
          </Button>
        }>
          <Menu placement="bottom-start">
            <Menu.Trigger class="flex h-9 items-center gap-2 self-start rounded-md px-2 text-v2-text-text-muted hover:bg-v2-overlay-simple-overlay-hover">
              <Icon name="phone-folder" />{language.t("session.new.project.add")}<Icon name="chevron-down" />
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Content>
                <MenuScroll>
                  <For each={model.ctx()?.projects.unique()}>
                    {(project) => <Menu.Item onSelect={() => open(project.worktree, true)}><bdi>{displayName(project)}</bdi></Menu.Item>}
                  </For>
                  <Menu.Item onSelect={() => action.start(draftID)}><Icon name="plus" />{language.t("session.new.project.add")}</Menu.Item>
                </MenuScroll>
              </Menu.Content>
            </Menu.Portal>
          </Menu>
          <p class="p-2 text-13-regular text-v2-text-text-muted">{language.t("home.sessions.empty.description")}</p>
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
