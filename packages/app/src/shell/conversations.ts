import { Schema } from "effect"
import { createContext, createMemo, useContext } from "solid-js"
import { createStore, produce } from "solid-js/store"
import { useLocation, useNavigate } from "@solidjs/router"
import { isNoProjectLocation } from "@opencode/ui/project-avatar"
import { useLanguage } from "@/runtime/i18n/language"
import { Persistence } from "@/runtime/persistence/schema"
import { Persist, persisted } from "@/runtime/persistence/storage"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { sessionTitle } from "@/session/title"
import { useLayout } from "@/shell/state/layout"
import { useTabs, type DraftTab } from "@/shell/tabs/tabs"
import { getRelativeTime } from "@/shell/time"
import { createSessionInbox, inboxArchived, type InboxEntry } from "@/shell/titlebar/inbox-model"
import { pathKey } from "@/workspaces/path-key"
import { createConversationWorkspace } from "@/shell/state/conversation-workspace"
import { useSettings } from "@/settings/model"
import { createMediaQuery } from "@solid-primitives/media"
import { usePlatform } from "@/runtime/platform/platform"

const SidebarPreferences = Persistence.struct({
  order: Schema.Literals(["updated", "created", "attention"]),
  collapsed: Persistence.record(Schema.Boolean),
  seenRequests: Persistence.record(Schema.Array(Schema.String)),
  seenCompletions: Persistence.record(Schema.Number),
  pinnedProjects: Persistence.array(Schema.String),
  pinnedSessions: Persistence.array(Schema.String),
  closedProjects: Persistence.record(Schema.String),
})

export const groupKey = (server: ServerConnection.Key, directory: string) => `${server}\0${pathKey(directory)}`

export const ConversationContext = createContext<ReturnType<typeof createConversations>>()

export const useConversations = () => useContext(ConversationContext)

// Home and the sidebar share one live index. Search, sort and archive browsing only affect the sidebar.
export function createConversations() {
  const language = useLanguage()
  const servers = useServers()
  const global = useGlobal()
  const layout = useLayout()
  const tabs = useTabs()
  const navigate = useNavigate()
  const location = useLocation<{ homeServer?: ServerConnection.Key }>()
  const inbox = createSessionInbox({ all: true, archived: true })
  const settings = useSettings()
  const platform = usePlatform()
  const narrow = createMediaQuery("(max-width: 767px)")
  const [drawer, setDrawer] = createStore({ open: false })

  const [prefs, setPrefs, , ready] = persisted(Persist.global("conversation-sidebar"), SidebarPreferences, {
    order: "updated",
    collapsed: {},
    seenRequests: {},
    seenCompletions: {},
    pinnedProjects: [],
    pinnedSessions: [],
    closedProjects: {},
  })

  const draft = createMemo(() => {
    const route = layout.route()

    if (route.type !== "draft") return

    return tabs.store.find((tab): tab is DraftTab => tab.type === "draft" && tab.draftID === route.draftID)
  })

  const home = () => layout.route().type === "home" || !!draft()?.home

  const connection = createMemo(() => {
    const route = layout.route()
    const target = route.type === "session" ? route.server : (draft()?.server ?? location.state?.homeServer)
    const key = target ?? tabs.lastTarget()?.server ?? layout.home.selection().server

    return servers.visible.find((item) => ServerConnection.key(item) === key) ?? servers.visible[0]
  })

  const server = createMemo(() => {
    const conn = connection()

    return conn && ServerConnection.key(conn)
  })

  const ctx = createMemo(() => {
    const key = server()

    return key && global.serverCtx(key)
  })

  const workspaceKey = createMemo(() => {
    const key = server()
    const route = layout.route()

    if (!key) return

    if (route.type === "session") {
      const current = ctx()?.data.session.get(route.sessionId)

      if (!current) return
      const directory = ctx()?.projects.forSession(current)?.worktree ?? current.location.directory

      return workspaceFor(key, directory)
    }

    const selection = layout.home.selection()

    const directory =
      route.type === "draft" ? draft()?.directory : selection.server === key ? selection.directory : undefined

    if (!directory) return route.type === "home" || (route.type === "draft" && draft()) ? groupKey(key, "") : undefined

    return workspaceFor(key, ctx()?.projects.forDirectory(directory)?.worktree ?? directory)
  })

  // Conversations with no project share one workspace layout, though each runs in its own folder.
  function workspaceFor(key: ServerConnection.Key, directory: string) {
    return groupKey(key, isNoProjectLocation(directory) ? "no-project" : directory)
  }

  const workspace = createConversationWorkspace(
    workspaceKey,
    settings.appearance.sidebarOpen,
    platform,
    settings.appearance.workspaceRightOpen,
  )

  tabs.bindWorkspace(() => (!narrow() && workspace.ready() && workspace.key() ? workspace : undefined))
  const sidebarOpen = () => (narrow() ? drawer.open : workspace.leftOpen())

  const setSidebarOpen = (value: boolean) => {
    if (narrow()) return setDrawer("open", value)
    workspace.setLeftOpen(value)
  }

  // A project the user closed in the sidebar stays hidden there and in every project picker, per server. The
  // pickers read this so the sidebar remains the single source of what "closed" means.
  const closed = (directory: string, key: ServerConnection.Key) =>
    prefs.closedProjects[groupKey(key, directory)] !== undefined

  const visibleOn = (directory: string, key: ServerConnection.Key | undefined) =>
    !!key && ready() && !closed(directory, key)

  const visible = (directory: string) => visibleOn(directory, server())

  const projects = createMemo(
    () =>
      ctx()
        ?.projects.unique()
        .filter((project) => visible(project.worktree)) ?? [],
  )

  const usedProjects = createMemo(
    () =>
      ctx()
        ?.projects.used()
        .filter((project) => visible(project.worktree)) ?? [],
  )

  const listed = (entry: InboxEntry) => {
    const project = entry.ctx.projects.forSession(entry.session)

    if (project) return visibleOn(project.worktree, entry.server)

    return entry.session.projectID === "global" && isNoProjectLocation(entry.session.location.directory)
  }

  const entries = createMemo(() => inbox.entries().filter((entry) => entry.server === server() && listed(entry)))

  const completionSeen = (entry: InboxEntry) =>
    entry.session.time.idle !== undefined && prefs.seenCompletions[entry.key] === entry.session.time.idle

  const waitingCounts = createMemo(() => {
    const counts = new Map<ServerConnection.Key, number>()

    for (const entry of inbox.entries()) {
      const waiting =
        entry.status === "approval" ||
        entry.status === "input" ||
        (entry.status === "failed" && !completionSeen(entry))

      if (!waiting || inboxArchived(entry) || !listed(entry)) continue
      counts.set(entry.server, (counts.get(entry.server) ?? 0) + 1)
    }

    return counts
  })

  const waitingOn = (key: ServerConnection.Key) => waitingCounts().get(key) ?? 0

  const waitingElsewhere = createMemo(() => {
    const current = server()

    return [...waitingCounts()].reduce((sum, [key, count]) => (key === current ? sum : sum + count), 0)
  })

  const recent = createMemo(() =>
    entries()
      .filter((entry) => !inboxArchived(entry))
      .slice(0, 4),
  )

  const title = (entry: InboxEntry) => sessionTitle(entry.session.title) ?? language.t("phone.draft.title")

  const time = (entry: InboxEntry) => {
    inbox.now("ready")

    return getRelativeTime(new Date(entry.session.time.updated).toISOString(), language.t, language.intl())
  }

  const reopen = (key: ServerConnection.Key, directory: string) => {
    const root = global.serverCtx(key)?.projects.forDirectory(directory)?.worktree ?? directory
    const id = groupKey(key, root)

    if (prefs.closedProjects[id] === undefined) return
    setPrefs(
      "closedProjects",
      produce((closed) => {
        delete closed[id]
      }),
    )
    setPrefs("collapsed", `false:${id}`, false)
  }

  const openHome = (key = server()) => {
    if (!key) return
    const existing = tabs.store.find((tab) => tab.type === "draft" && tab.home && tab.server === key)

    if (existing) return tabs.select(existing)
    navigate("/", { state: { homeServer: key } })
  }

  return {
    inbox,
    prefs,
    setPrefs,
    ready,
    connection,
    server,
    ctx,
    closed,
    projects,
    usedProjects,
    entries,
    completionSeen,
    waitingOn,
    waitingElsewhere,
    recent,
    title,
    time,
    draft,
    home,
    openHome,
    reopen,
    workspace,
    sidebarOpen,
    setSidebarOpen,
  }
}
