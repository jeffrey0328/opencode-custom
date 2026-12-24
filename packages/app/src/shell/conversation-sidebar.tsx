import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js"
import { createStore, produce } from "solid-js/store"
import { Portal } from "solid-js/web"
import { createMediaQuery } from "@solid-primitives/media"
import { useDialog } from "@opencode/ui/context/dialog"
import { Icon } from "@opencode/ui/icon"
import { IconButton } from "@opencode/ui/icon-button"
import { Loader } from "@opencode/ui/loader"
import { Menu } from "@opencode/ui/menu"
import { MenuScroll } from "@opencode/ui/menu-scroll"
import { displayName } from "@opencode/ui/project-avatar"
import { Updater } from "@opencode/plugin/gui/updater"
import { useLanguage } from "@/runtime/i18n/language"
import { createIpcClients } from "@/runtime/plugin/ipc"
import { BuiltinSidebarItem } from "@opencode/plugin/gui/builtin"
import { usePluginHost } from "@/runtime/plugin/host"
import { usePlatform } from "@/runtime/platform/platform"
import { createPresence } from "@/runtime/presence"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useRevealProject } from "@/home/projects/reveal"
import { useGlobal } from "@/runtime/server/runtime"
import { useSettingsCommand, useSettingsDialog } from "@/settings/command"
import { useCommand } from "@/shell/commands/command"
import { Collapse } from "@/shell/collapse"
import { compareConversations } from "@/shell/conversation-order"
import { ConversationDeviceMenu } from "@/shell/conversation-device"
import { SidebarToggle } from "@/shell/sidebar-toggle"
import { useTabs } from "@/shell/tabs/tabs"
import { WorkspacePageSidebarMenu } from "@/runtime/plugin/workspace-pages"
import { createPluginPages, pluginPageKey } from "@/runtime/plugin/pages"
import { inboxArchived, type InboxEntry } from "@/shell/titlebar/inbox-model"
import { DeleteInboxSessionDialog } from "@/shell/titlebar/inbox"
import { reorderPins } from "@/shell/titlebar/recent-sessions-model"
import { type createConversations, groupKey } from "@/shell/conversations"

type PinList = "pinnedProjects" | "pinnedSessions"

type ConversationGroup = {
  name: string
  server: ServerConnection.Key
  directory: string
  keys: string[]
}

const pinFormat = (list: PinList) => `application/x-opencode-sidebar-${list.toLowerCase()}`

function orderedKeys(keys: readonly string[], pins: readonly string[]) {
  const existing = new Set(keys)
  const pinned = pins.filter((key) => existing.delete(key))

  return [...pinned, ...existing]
}

const orderLabels = {
  updated: "sidebar.recent.view.sortBy.updated",
  created: "sidebar.recent.view.sortBy.created",
  attention: "sidebar.inbox.section.needsAttention",
} as const

const orders: readonly (keyof typeof orderLabels)[] = ["updated", "created", "attention"]

const noticeLabels = {
  approval: "notification.permission.title",
  input: "notification.question.title",
  done: "sidebar.inbox.status.done",
  failed: "sidebar.inbox.status.failed",
  working: "sidebar.inbox.status.working",
  ready: "sidebar.inbox.status.done",
} as const

// A project lists its newest conversations first and keeps the rest behind "Show more".
const PROJECT_LIMIT = 5

// The status groups sit between Pinned and the projects, in this order. Each conversation joins the group its dot
// shows: running, waiting on the user or failed, or finished.
const statusKinds = ["working", "attention", "completed"] as const

type StatusKind = (typeof statusKinds)[number]

const statusKindLabels = {
  working: "sidebar.conversations.status.working",
  attention: "sidebar.conversations.status.attention",
  completed: "sidebar.conversations.status.completed",
} as const

async function searchTranscript(entry: InboxEntry, term: string, signal: AbortSignal) {
  let cursor: string | undefined

  do {
    const page = await entry.ctx.sdk.api.message.list(
      { sessionID: entry.session.id, limit: 50, order: "desc", cursor },
      { signal },
    )

    const found = page.data.some((message) => {
      if (message.type === "user" || message.type === "synthetic") return message.text.toLowerCase().includes(term)

      if (message.type !== "assistant") return false

      return message.content.some((part) => part.type === "text" && part.text.toLowerCase().includes(term))
    })

    if (found) return true
    cursor = page.cursor.next ?? undefined
  } while (cursor && !signal.aborted)

  return false
}

function ConversationUpdateItem() {
  const language = useLanguage()
  const command = useCommand()
  const platform = usePlatform()
  const ipcs = createIpcClients(platform.plugins)

  onCleanup(() => ipcs.dispose())

  const status = () => ipcs.typed(Updater)?.state()?.status
  const available = () => status() === "ready" || status() === "download-required"
  const busy = () => status() === "checking" || status() === "downloading" || status() === "installing"

  const label = () =>
    language.t(available() ? "sidebar.conversations.update.ready" : "sidebar.conversations.update.check")

  return (
    <Menu.Item
      aria-busy={busy() || undefined}
      disabled={busy()}
      onSelect={() => command.trigger(available() ? "updater.install" : "updater.check")}
    >
      <Show when={!busy()} fallback={<Loader />}><Icon name="download" /></Show>
      {label()}
    </Menu.Item>
  )
}

export function ConversationSidebar(props: { mount?: HTMLElement; model: ReturnType<typeof createConversations> }) {
  const language = useLanguage()
  const command = useCommand()
  const dialog = useDialog()
  const global = useGlobal()
  const tabs = useTabs()
  const openSettings = useSettingsCommand()
  const customize = useSettingsDialog("extensions")
  const computers = useSettingsDialog("servers")
  const servers = useServers()
  const reveal = useRevealProject()
  const model = props.model
  const inbox = model.inbox
  const pluginPages = createPluginPages()
  const plugins = usePluginHost()
  const pluginItems = () => plugins.items(BuiltinSidebarItem).filter((item) => plugins.builtin(item.plugin))
  const prefs = model.prefs
  const setPrefs = model.setPrefs
  const narrow = createMediaQuery("(max-width: 767px)")

  const dismiss = () => {
    if (narrow()) props.model.setSidebarOpen(false)
  }

  const openExtension = (key: string) => {
    dismiss()

    if (!narrow() && model.workspace.openPage(key)) return
    const page = pluginPages.list().find((item) => pluginPageKey(item.plugin, item.value.id) === key)

    if (page) tabs.togglePage({ plugin: page.plugin, page: page.value.id })
  }

  const [state, setState] = createStore<{
    archived: boolean
    query: string
    matches: Record<string, boolean>
    searching: boolean
    searchFailed: boolean
    searchCollapsed: Record<string, boolean>
    selectedProjects: string[] | undefined
    selectionAnchor: string | undefined
    expandedProjects: Record<string, boolean>
  }>({
    archived: false,
    query: "",
    matches: {},
    searching: false,
    searchFailed: false,
    searchCollapsed: {},
    selectedProjects: undefined,
    selectionAnchor: undefined,
    expandedProjects: {},
  })

  let searchField: HTMLInputElement | undefined

  const title = model.title

  const requestIDs = (entry: InboxEntry) => {
    if (entry.status !== "approval" && entry.status !== "input") return []

    return [inbox.permission(entry)?.id, inbox.form(entry)?.id].filter((id): id is string => !!id)
  }

  const completionSeen = model.completionSeen

  const markSeen = (entry: InboxEntry) => {
    const requests = requestIDs(entry)

    if (requests.length && requests.some((id) => !prefs.seenRequests[entry.key]?.includes(id))) {
      setPrefs("seenRequests", entry.key, requests)
    }

    if ((entry.status !== "done" && entry.status !== "failed") || completionSeen(entry)) return

    if (entry.session.time.idle !== undefined) setPrefs("seenCompletions", entry.key, entry.session.time.idle)
    inbox.markViewed(entry)
  }

  const selected = createMemo(() => inbox.entries().find(inbox.selected))
  createEffect(() => {
    const entry = selected()

    if (!model.ready() || !entry) return
    // Follow the main route so opening a session by any entry point clears the same notifications.
    markSeen(entry)
  })

  const open = (entry: InboxEntry) => {
    dismiss()
    // Leaving a page open across the main area returns to the conversation the row opens.
    model.workspace.openPage(undefined)
    markSeen(entry)
    inbox.open(entry)
  }

  const notifications = createMemo(() =>
    model.entries().filter((entry) => {
      if (inbox.selected(entry) || inboxArchived(entry)) return false

      if (entry.status === "done") return !completionSeen(entry)

      return requestIDs(entry).some((id) => !prefs.seenRequests[entry.key]?.includes(id))
    }),
  )

  const term = createMemo(() => state.query.trim().toLowerCase())

  const inScope = createMemo(() =>
    model.entries().filter((entry) => inboxArchived(entry) === state.archived),
  )

  const searchable = createMemo(
    () =>
      term()
        ? inScope()
            .map((entry) => entry.key)
            .toSorted()
        : [],
    undefined,
    { equals: (a, b) => a.length === b.length && a.every((key, index) => key === b[index]) },
  )

  createEffect(() => {
    const query = term()
    const archived = state.archived
    const keys = searchable()
    setState({ matches: {}, searching: !!query, searchFailed: false, searchCollapsed: {} })

    if (!query) return

    // Search only on demand, outside the timeline's transcript store. New keystrokes cancel old reads.
    const controller = new AbortController()

    const timer = setTimeout(() => {
      const result = keys.flatMap((key) => {
        const entry = inbox.byKey().get(key)

        return entry && !title(entry).toLowerCase().includes(query) ? [entry] : []
      })

      const queue = result.values()
      const signal = controller.signal

      const worker = async () => {
        for (const entry of queue) {
          if (signal.aborted || archived !== state.archived) return

          const match = await searchTranscript(entry, query, signal).catch(() => {
            if (!signal.aborted) setState("searchFailed", true)

            return false
          })

          if (match && !signal.aborted) setState("matches", entry.key, true)
        }
      }

      void Promise.all(Array.from({ length: 4 }, worker)).then(() => {
        if (!signal.aborted) setState("searching", false)
      })
    }, 220)

    onCleanup(() => {
      clearTimeout(timer)
      controller.abort()
    })
  })

  const visibleConversations = createMemo(() => {
    const query = term()

    return inScope().filter((entry) => !query || title(entry).toLowerCase().includes(query) || state.matches[entry.key])
  })

  const pinnedConversationKeys = createMemo(() => {
    const visible = new Set(visibleConversations().map((entry) => entry.key))

    return prefs.pinnedSessions.filter((key) => visible.has(key))
  })

  const groups = createMemo(() => {
    const query = term()
    const pinned = new Set(pinnedConversationKeys())

    const order = prefs.order
    const list = visibleConversations().toSorted((a, b) => compareConversations(order, a, b))

    const grouped = new Map<string, ConversationGroup>()

    for (const entry of list) {
      const isPinned = pinned.has(entry.key)

      if (isPinned && (query || state.archived)) continue
      const project = entry.ctx.projects.forSession(entry.session)

      // Conversations with no project sit in their own section, not in a project group.
      if (!project) continue

      const key = groupKey(entry.server, project.worktree)
      const current = grouped.get(key)

      if (current) {
        if (!isPinned) current.keys.push(entry.key)
        continue
      }

      grouped.set(key, {
        name: displayName(project),
        server: entry.server,
        directory: project.worktree,
        keys: isPinned ? [] : [entry.key],
      })
    }

    // Projects with no conversations still need a place to start their first one.
    const server = model.server()

    if (!state.archived && !query && server) {
        for (const project of model.projects()) {
          const key = groupKey(server, project.worktree)

          if (grouped.has(key)) continue
          grouped.set(key, { name: displayName(project), server, directory: project.worktree, keys: [] })
        }
    }

    return grouped
  })

  const unassignedKeys = createMemo(() => {
    const pinned = new Set(pinnedConversationKeys())

    return visibleConversations()
      .toSorted((a, b) => compareConversations(prefs.order, a, b))
      .filter((entry) => !pinned.has(entry.key) && !entry.ctx.projects.forSession(entry.session))
      .map((entry) => entry.key)
  })

  const unassignedClosed = () => !!prefs.collapsed.unassigned

  const projectKeys = createMemo(() => orderedKeys([...groups().keys()], prefs.pinnedProjects))
  const selectedProjects = () => state.selectedProjects?.filter((key) => groups().has(key)) ?? []

  const selectProject = (key: string, extend: boolean) => {
    const selection = selectedProjects()
    const keys = projectKeys()
    const anchor = state.selectionAnchor === undefined ? -1 : keys.indexOf(state.selectionAnchor)
    const target = keys.indexOf(key)

    if (extend && anchor >= 0 && target >= 0) {
      const range = keys.slice(Math.min(anchor, target), Math.max(anchor, target) + 1)
      setState("selectedProjects", [...new Set([...selection, ...range])])

      return
    }

    setState({
      selectedProjects: selection.includes(key) ? selection.filter((item) => item !== key) : [...selection, key],
      selectionAnchor: key,
    })
  }

  const closeProjects = (keys: readonly string[]) => {
    setPrefs(
      "closedProjects",
      produce((closed) => {
        for (const key of keys) {
          const project = groups().get(key)

          if (project) closed[key] = project.name
        }
      }),
    )
    setState({ selectedProjects: undefined, selectionAnchor: undefined })
  }

  const togglePin = (list: PinList, key: string) =>
    setPrefs(list, (pins) => (pins.includes(key) ? pins.filter((pin) => pin !== key) : [key, ...pins]))

  const dragPin = (list: PinList, key: string, event: DragEvent) => {
    if (!event.dataTransfer || !prefs[list].includes(key)) return
    event.dataTransfer.effectAllowed = "move"
    event.dataTransfer.setData(pinFormat(list), key)
  }

  const allowPinDrop = (list: PinList, key: string, event: DragEvent) => {
    if (!event.dataTransfer?.types.includes(pinFormat(list)) || !prefs[list].includes(key)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = "move"
  }

  const movePin = (list: PinList, keys: readonly string[], source: string, target: string, after: boolean) => {
    if (source === target || !keys.includes(source) || !keys.includes(target)) return
    const visible = keys.filter((key) => prefs[list].includes(key))

    if (!visible.includes(source) || !visible.includes(target)) return
    const next = visible.filter((key) => key !== source)
    next.splice(next.indexOf(target) + Number(after), 0, source)
    setPrefs(list, (pins) => reorderPins(pins, visible, next))
  }

  const dropPin = (list: PinList, keys: readonly string[], target: string, event: DragEvent, row: HTMLElement) => {
    const source = event.dataTransfer?.getData(pinFormat(list))

    if (!source) return
    event.preventDefault()
    const bounds = row.getBoundingClientRect()
    movePin(list, keys, source, target, event.clientY > bounds.top + bounds.height / 2)
  }

  const pinMenu = (list: PinList, key: string, keys: () => readonly string[]) => {
    const visible = () => keys().filter((item) => prefs[list].includes(item))
    const index = () => visible().indexOf(key)
    const label = list === "pinnedProjects" ? "sidebar.conversations.projects" : "sidebar.conversations.session"

    return (
      <>
        <Menu.Item onSelect={() => togglePin(list, key)}>
          <Icon name="pin" />
          {language.t(index() < 0 ? `${label}.pin` : `${label}.unpin`)}
        </Menu.Item>
        <Show when={index() > 0}>
          <Menu.Item onSelect={() => movePin(list, keys(), key, visible()[index() - 1], false)}>
            <Icon name="arrow-up" />
            {language.t("sidebar.recent.moveUp")}
          </Menu.Item>
        </Show>
        <Show when={index() >= 0 && index() < visible().length - 1}>
          <Menu.Item onSelect={() => movePin(list, keys(), key, visible()[index() + 1], true)}>
            <Icon name="chevron-down" />
            {language.t("sidebar.recent.moveDown")}
          </Menu.Item>
        </Show>
      </>
    )
  }

  const serverConnection = (key: ServerConnection.Key) =>
    servers.list.find((item) => ServerConnection.key(item) === key)

  const canOpenProjectFolder = (group: ConversationGroup) =>
    !!group.directory && reveal.canOpenDirectory(serverConnection(group.server))

  const startInProject = (key: string, group: ConversationGroup) => {
    const ctx = global.serverCtx(group.server)

    if (!ctx) return

    setState({ archived: false, query: "" })
    setPrefs("collapsed", `false:${key}`, false)
    ctx.projects.touch(group.directory)
    void tabs.newDraft({ server: group.server, directory: group.directory })
  }

  command.register("conversation-sidebar", () => [
    {
      id: "conversation-sidebar.home",
      title: language.t("desktop.home"),
      hidden: true,
      onSelect: () => {
        dismiss()
        setState({ query: "", archived: false })
        model.workspace.openPage(undefined)
        model.openHome()
      },
    },
    {
      id: "conversation-sidebar.search",
      title: language.t("command.session.search"),
      hidden: true,
      onSelect: () => {
        props.model.setSidebarOpen(true)
        requestAnimationFrame(() => searchField?.focus())
      },
    },
  ])

  const status = (entry: InboxEntry) => {
    if (inboxArchived(entry)) return "ready"

    if ((entry.status === "done" || entry.status === "failed") && (inbox.selected(entry) || completionSeen(entry)))
      return "ready"

    return entry.status
  }

  // The same conversations the projects list, grouped by the dot each row shows and then by update time. A
  // conversation keeps its project entry: the status group is a second entry point, pinned rows included.
  const statusGroups = createMemo(() => {
    if (term() || state.archived) return []

    const members: Record<StatusKind, InboxEntry[]> = { working: [], attention: [], completed: [] }

    for (const entry of visibleConversations()) {
      const value = status(entry)

      if (value === "working") members.working.push(entry)
      else if (value === "approval" || value === "input" || value === "failed") members.attention.push(entry)
      else if (value === "done") members.completed.push(entry)
    }

    // An empty group renders nothing; its collapsed key stays in prefs when conversations join it again.
    return statusKinds.flatMap((kind) => {
      const entries = members[kind].toSorted((a, b) => compareConversations("updated", a, b))

      return entries.length ? [{ kind, entries }] : []
    })
  })

  const pinnedClosed = () =>
    term() ? !!state.searchCollapsed["pinned"] : !!prefs.collapsed[`${state.archived}:pinned`]

  const togglePinned = () => {
    if (term()) return setState("searchCollapsed", "pinned", !pinnedClosed())
    setPrefs("collapsed", `${state.archived}:pinned`, !pinnedClosed())
  }

  // The whole Projects section folds away and returns without touching each project's own collapse state, which
  // lives in its own prefs key.
  const projectsClosed = () =>
    term() ? !!state.searchCollapsed["projects"] : !!prefs.collapsed[`${state.archived}:projects`]

  const toggleProjects = () => {
    if (term()) return setState("searchCollapsed", "projects", !projectsClosed())
    setPrefs("collapsed", `${state.archived}:projects`, !projectsClosed())
  }

  function ConversationRow(props: { entryKey: string; pinned?: boolean }) {
    const entry = () => inbox.byKey().get(props.entryKey)!
    const dot = () => status(entry())

    const menuItems = () => (
      <>
        {pinMenu("pinnedSessions", props.entryKey, pinnedConversationKeys)}
        <Menu.Separator />
        <Menu.Item
          onSelect={() => void (inboxArchived(entry()) ? inbox.unarchive(entry()) : inbox.archive(entry()))}
        >
          <Icon name="archive" />
          {language.t(
            inboxArchived(entry())
              ? "sidebar.conversations.session.unarchive"
              : "sidebar.conversations.session.archive",
          )}
        </Menu.Item>
        <Menu.Item
          onSelect={() => {
            const target = entry()
            void dialog.show(() => (
              <DeleteInboxSessionDialog title={target.session.title} onConfirm={() => void inbox.remove(target)} />
            ))
          }}
        >
          <Icon name="close" />
          {language.t("sidebar.conversations.session.delete")}
        </Menu.Item>
      </>
    )

    return (
      <Menu.Context modal={false}>
        <Menu.Context.Trigger as="div" class="conversation-row-wrap">
          <button
            type="button"
            aria-current={inbox.selected(entry()) ? "page" : undefined}
            draggable={!!props.pinned}
            onDragStart={(event: DragEvent) => dragPin("pinnedSessions", props.entryKey, event)}
            onDragOver={(event: DragEvent) => allowPinDrop("pinnedSessions", props.entryKey, event)}
            onDrop={(event: DragEvent & { currentTarget: HTMLElement }) =>
              dropPin("pinnedSessions", pinnedConversationKeys(), props.entryKey, event, event.currentTarget)
            }
            class="conversation-row"
            aria-label={title(entry())}
            data-pinned={props.pinned ? "" : undefined}
            onClick={() => open(entry())}
          >
            <Show when={dot() === "ready" ? undefined : dot()}>
              {(visible) => (
                <span
                  class="conversation-row-dot size-2 shrink-0 rounded-full"
                  role="img"
                  aria-label={language.t(noticeLabels[visible()])}
                  classList={{
                    "bg-v2-state-fg-warning": dot() === "approval" || dot() === "input",
                    "bg-v2-state-fg-danger": dot() === "failed",
                    "bg-v2-state-fg-success": dot() === "done",
                    "bg-[#526fe0] motion-safe:animate-pulse": dot() === "working",
                  }}
                />
              )}
            </Show>
            <Show when={props.pinned}><Icon name="pin" class="shrink-0" /></Show>
            <bdi class="truncate" title={title(entry())}>
              {title(entry())}
            </bdi>
            <time aria-hidden="true">{model.time(entry())}</time>
          </button>
          <Menu placement="bottom-end" gutter={4} modal={false}>
            <Menu.Trigger
              as={IconButton}
              type="button"
              variant="ghost-muted"
              size="small"
              class="conversation-row-more"
              icon={<Icon name="outline-dots" />}
              aria-label={language.t("common.moreOptions")}
            />
            <Menu.Portal>
              <Menu.Content class="bean-flyout">{menuItems()}</Menu.Content>
            </Menu.Portal>
          </Menu>
        </Menu.Context.Trigger>
        <Menu.Context.Portal>
          <Menu.Context.Content class="bean-flyout">{menuItems()}</Menu.Context.Content>
        </Menu.Context.Portal>
      </Menu.Context>
    )
  }

  const footer = () => (
      <nav class="conversation-footer" aria-label={language.t("sidebar.sessions")}>
        <Menu gutter={6} placement="top-start">
          <Menu.Trigger class="flex h-9 items-center gap-2 rounded-lg px-2 hover:bg-v2-overlay-simple-overlay-hover">
            <Icon name="outline-dots" />{language.t("desktop.more")}
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Content class="bean-flyout bean-more-menu !min-w-[218px] text-[13px] [&_[role=menuitem]]:!min-h-11">
              <Menu.Item onSelect={() => command.trigger("automations.open")}>
                <Icon name="clock" />{language.t("automations.title")}
              </Menu.Item>
              <Menu.Item onSelect={customize}>
                <Icon name="phone-sliders" />{language.t("settings.experimental.sidebarOrganize.customize")}
              </Menu.Item>
              <For each={pluginItems()}>
                {(item) => (
                  <Menu.Item onSelect={() => item.value.run()}>
                    <Icon name={item.value.icon} />{item.value.title}
                  </Menu.Item>
                )}
              </For>
              <Menu.Item onSelect={computers}>
                <Icon name="monitor" />{language.t("settings.desktop.computers")}
              </Menu.Item>
              <Menu.Item onSelect={openSettings}>
                <Icon name="settings-gear" />{language.t("sidebar.settings")}
              </Menu.Item>
              <Menu.Separator />
              <ConversationUpdateItem />
            </Menu.Content>
          </Menu.Portal>
        </Menu>
        <div class="flex-1" />
        <Menu gutter={6} placement="top-end">
          <Menu.Trigger
            as={IconButton}
            type="button"
            variant="ghost-muted"
            size="large"
            class="relative"
            icon={
              <>
                <Icon name="phone-bell" />
                <Show when={notifications().length}>
                  <span
                    class="absolute end-0 top-0 min-w-3.5 rounded-full bg-v2-state-fg-warning px-0.5 text-[10px] leading-3.5 text-v2-background-bg-base"
                    aria-hidden="true"
                  >
                    {notifications().length}
                  </span>
                </Show>
              </>
            }
            aria-label={language.t("settings.tab.notifications")}
            title={language.t("settings.tab.notifications")}
          />
          <Menu.Portal>
            <Menu.Content class="bean-flyout w-64">
              <MenuScroll>
                <Show
                  when={notifications().length}
                  fallback={<Menu.Item disabled>{language.t("sidebar.conversations.notifications.empty")}</Menu.Item>}
                >
                  <For each={notifications().map((entry) => entry.key)}>
                    {(key) => {
                      const entry = () => inbox.byKey().get(key)!

                      return (
                        <Menu.Item onSelect={() => open(entry())} class="!h-auto !py-1.5">
                          <span class="flex min-w-0 flex-col">
                            <span class="truncate">{title(entry())}</span>
                            <span class="text-v2-text-text-muted">{language.t(noticeLabels[entry().status])}</span>
                          </span>
                        </Menu.Item>
                      )
                    }}
                  </For>
                </Show>
              </MenuScroll>
            </Menu.Content>
          </Menu.Portal>
        </Menu>
        <IconButton
          type="button"
          variant="ghost-muted"
          size="large"
          icon={<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true">
            <path d="M3 10 12 3l9 7v10h-6v-7H9v7H3Z" />
          </svg>}
          aria-label={language.t("desktop.home")}
          aria-current={model.home() ? "page" : undefined}
          title={language.t("desktop.home")}
          onClick={() => command.trigger("conversation-sidebar.home")}
        />
      </nav>
  )

  return (
      <Show when={props.mount} keyed>
        {(mount) => (
          <Portal mount={mount} ref={(element) => (element.className = "conversation-sidebar")}>
            <div class="flex h-[76px] shrink-0 items-center justify-between gap-2" data-tauri-drag-region>
              <ConversationDeviceMenu
                model={model}
                onBeforeSelect={() =>
                  setState({ query: "", archived: false, selectedProjects: undefined, selectionAnchor: undefined })
                }
              />
              <SidebarToggle />
            </div>
            <label class="conversation-search">
              <Icon name="phone-search" />
              <input
                ref={searchField}
                type="search"
                value={state.query}
                aria-label={language.t("sidebar.conversations.search")}
                placeholder={language.t("desktop.search")}
                class="min-w-0 flex-1 bg-transparent text-v2-text-text-base outline-none"
                onInput={(event) => setState("query", event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && state.query) {
                    event.preventDefault()
                    setState("query", "")
                  }
                }}
              />
              <Show when={!state.query}><kbd aria-hidden="true">{command.keybind("sessions.search").replaceAll("+", " ")}</kbd></Show>
            </label>
            <button type="button" class="conversation-action" aria-current={model.draft() && !model.home() ? "page" : undefined}
              onClick={() => {
                dismiss()
                setState({ query: "", archived: false })
                model.workspace.openPage(undefined)
                command.trigger("tab.new")
              }}>
              <Icon name="edit" />{language.t("phone.draft.title")}
              <kbd aria-hidden="true">{command.keybind("tab.new").replaceAll("+", " ")}</kbd>
            </button>
            <WorkspacePageSidebarMenu onOpen={openExtension} />
            <div class="mt-0.5 min-h-0 flex-1 overflow-y-auto" data-scrollable data-focus-scope aria-busy={state.searching || inbox.loading()}>
              <Show when={pinnedConversationKeys().length}>
                <section aria-label={language.t("sidebar.conversations.pinned")}>
                  <button
                    type="button"
                    class="conversation-heading conversation-heading-toggle"
                    aria-expanded={!pinnedClosed()}
                    onClick={togglePinned}
                  >
                    <span class="truncate">{language.t("sidebar.recent.pin")}</span>
                    <Icon
                      name={pinnedClosed() ? "phone-chevron-right" : "phone-chevron-down"}
                      classList={{ "shrink-0": true, "rtl:rotate-180": pinnedClosed() }}
                    />
                  </button>
                  <Collapse class="conversation-collapse" collapsed={pinnedClosed}>
                    <For each={pinnedConversationKeys()}>
                      {(entryKey) => <ConversationRow entryKey={entryKey} pinned />}
                    </For>
                  </Collapse>
                </section>
              </Show>
              <For each={statusGroups()}>
                {(group) => {
                  const key = () => `status:${group.kind}`
                  const closed = () => !!prefs.collapsed[key()]

                  return (
                    <section class="conversation-status" role="group" aria-label={language.t(statusKindLabels[group.kind])}>
                      <button type="button" aria-expanded={!closed()} onClick={() => setPrefs("collapsed", key(), !closed())}>
                        <bdi class="truncate">{language.t(statusKindLabels[group.kind])}</bdi>
                        <Icon name={closed() ? "phone-chevron-right" : "phone-chevron-down"} classList={{ "shrink-0": true, "rtl:rotate-180": closed() }} />
                      </button>
                      <Collapse class="conversation-collapse" collapsed={closed}>
                        <For each={group.entries}>{(entry) => <ConversationRow entryKey={entry.key} />}</For>
                      </Collapse>
                    </section>
                  )
                }}
              </For>
            <div class="conversation-heading group">
              <button
                type="button"
                class="conversation-heading-toggle me-auto min-w-0"
                aria-expanded={!projectsClosed()}
                onClick={toggleProjects}
              >
                <span class="truncate">
                  {language.t(
                    term()
                      ? "sidebar.conversations.search.results"
                      : state.archived
                        ? "sidebar.inbox.section.archived"
                        : "home.projects",
                  )}
                </span>
                <Icon name={projectsClosed() ? "phone-chevron-right" : "phone-chevron-down"} classList={{ "shrink-0": true, "rtl:rotate-180": projectsClosed() }} />
              </button>
              <IconButton type="button" variant="ghost-muted" icon={<Icon name="archive" />}
                aria-label={language.t(state.archived ? "sidebar.conversations.active" : "sidebar.inbox.section.archived")}
                title={language.t(state.archived ? "sidebar.conversations.active" : "sidebar.inbox.section.archived")}
                aria-pressed={state.archived} onClick={() => setState("archived", !state.archived)} />
              <Menu gutter={4} placement="bottom-end">
                <Menu.Trigger
                  as={IconButton}
                  type="button"
                  variant="ghost-muted"
                  icon={<Icon name="outline-dots" />}
                  aria-label={language.t("sidebar.conversations.projects.manage")}
                  title={language.t("sidebar.conversations.projects.manage")}
                />
                <Menu.Portal>
                  <Menu.Content class="bean-flyout">
                    <Menu.Item
                      disabled={!projectKeys().length}
                      onSelect={() => setState({ selectedProjects: [], selectionAnchor: undefined })}
                    >
                      {language.t("sidebar.conversations.projects.select")}
                    </Menu.Item>
                  </Menu.Content>
                </Menu.Portal>
              </Menu>
              <Menu gutter={4} placement="bottom-end">
                <Menu.Trigger
                  as={IconButton}
                  type="button"
                  variant="ghost-muted"
                  aria-label={language.t("sidebar.recent.view.sortBy")}
                  title={language.t("sidebar.recent.view.sortBy")}
                  icon={
                    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16">
                      <path d="M2 4h12M4 8h8m-6 4h4" fill="none" stroke="currentColor" stroke-linecap="round" />
                    </svg>
                  }
                />
                <Menu.Portal>
                  <Menu.Content class="bean-flyout">
                    <Menu.RadioGroup
                      value={prefs.order}
                      onChange={(value) => {
                        if (value === "updated" || value === "created" || value === "attention")
                          setPrefs("order", value)
                      }}
                    >
                      <For each={orders}>
                        {(order) => (
                          <Menu.RadioItem value={order} closeOnSelect>
                            {language.t(orderLabels[order])}
                          </Menu.RadioItem>
                        )}
                      </For>
                    </Menu.RadioGroup>
                  </Menu.Content>
                </Menu.Portal>
              </Menu>
            </div>
            <Collapse class="conversation-collapse" collapsed={projectsClosed}>
            <Show when={state.selectedProjects !== undefined}>
              <div class="flex items-center gap-1 px-1 pb-1">
                <button
                  type="button"
                  class="min-h-7 rounded-md px-1.5 text-13-regular hover:bg-v2-overlay-simple-overlay-hover disabled:opacity-50"
                  disabled={!selectedProjects().length}
                  onClick={() => closeProjects(selectedProjects())}
                >
                  {language.t("sidebar.conversations.projects.closeSelected")}
                </button>
                <button
                  type="button"
                  class="ms-auto min-h-7 rounded-md px-1.5 text-13-regular hover:bg-v2-overlay-simple-overlay-hover"
                  onClick={() => setState({ selectedProjects: undefined, selectionAnchor: undefined })}
                >
                  {language.t("common.cancel")}
                </button>
              </div>
            </Show>
              <For each={projectKeys()}>
                {(groupKey) => {
                  const group = () => groups().get(groupKey)!
                  const key = () => `${state.archived}:${groupKey}`
                  const closed = () => (term() ? state.searchCollapsed[groupKey] : prefs.collapsed[key()])
                  const expanded = () => !!state.expandedProjects[groupKey]

                  const [element, setElement] = createSignal<HTMLElement | null>(null)
                  const [animated, setAnimated] = createSignal(false)
                  const presence = createPresence({ show: () => !closed(), element })

                  const shownKeys = createMemo(() => {
                    // A collapsed project hides all of its rows; the exit animation keeps them mounted until it ends.
                    if (closed() && !presence.present()) return []

                    // Searching lists every match; a limited project shows its newest few and the rest wait behind
                    // "Show more". A collapsed one hides them all.
                    if (term()) return group().keys

                    return group().keys.slice(0, PROJECT_LIMIT)
                  })

                  const overflowing = createMemo(
                    () => !closed() && !term() && group().keys.length > PROJECT_LIMIT,
                  )

                  // The rows behind "Show more" live in their own collapsing container, so the button slides them in
                  // and out instead of mounting them at once.
                  const restKeys = createMemo(() =>
                    term() || group().keys.length <= PROJECT_LIMIT ? [] : group().keys.slice(PROJECT_LIMIT),
                  )

                  const restCollapsed = createMemo(() => closed() || !expanded())

                  return (
                    <section class="mb-2">
                      <div class="conversation-project" role="group" aria-label={group().name}>
                        <Menu.Context modal={false}>
                          <Menu.Context.Trigger
                            as="button"
                            type="button"
                            aria-expanded={state.selectedProjects === undefined ? !closed() : undefined}
                            aria-pressed={
                              state.selectedProjects === undefined ? undefined : selectedProjects().includes(groupKey)
                            }
                            draggable={state.selectedProjects === undefined && prefs.pinnedProjects.includes(groupKey)}
                            onDragStart={(event: DragEvent) => dragPin("pinnedProjects", groupKey, event)}
                            onDragOver={(event: DragEvent) => allowPinDrop("pinnedProjects", groupKey, event)}
                            onDrop={(event: DragEvent & { currentTarget: HTMLElement }) =>
                              dropPin("pinnedProjects", projectKeys(), groupKey, event, event.currentTarget)
                            }
                            class="conversation-action min-w-0 flex-1"
                            onClick={(event: MouseEvent & { currentTarget: HTMLButtonElement }) => {
                              if (state.selectedProjects !== undefined) return selectProject(groupKey, event.shiftKey)

                              const trigger = event.currentTarget

                              if (!closed() && trigger.closest("section")?.contains(document.activeElement)) {
                                trigger.focus({ preventScroll: true })
                              }

                              if (!closed()) {
                                setElement(
                                  trigger.closest("section")?.querySelector<HTMLElement>(".conversation-project-row") ??
                                    null,
                                )
                              }

                              setAnimated(true)

                              if (term()) return setState("searchCollapsed", groupKey, !closed())
                              setPrefs("collapsed", key(), !closed())
                            }}
                          >
                            <Icon name={closed() ? "phone-folder" : "phone-folder-open"} class="shrink-0" />
                            <bdi class="truncate" title={group().name}>
                              {group().name}
                            </bdi>
                            <Show when={prefs.pinnedProjects.includes(groupKey)}>
                              <Icon name="pin" class="shrink-0" aria-label={language.t("sidebar.recent.pinned")} />
                            </Show>
                          </Menu.Context.Trigger>
                          <Menu.Context.Portal>
                            <Menu.Context.Content class="bean-flyout">
                              {pinMenu("pinnedProjects", groupKey, projectKeys)}
                              <Show when={canOpenProjectFolder(group())}>
                                <Menu.Item
                                  onSelect={() => {
                                    const current = group()
                                    reveal.openDirectory(serverConnection(current.server), current.directory)
                                  }}
                                >
                                  <Icon name="folder" />
                                  {language.t("sidebar.conversations.projects.showInFolder")}
                                </Menu.Item>
                              </Show>
                              <Menu.Separator />
                              <Menu.Item onSelect={() => closeProjects([groupKey])}>
                                <Icon name="close" />
                                {language.t("sidebar.conversations.projects.close")}
                              </Menu.Item>
                            </Menu.Context.Content>
                          </Menu.Context.Portal>
                        </Menu.Context>
                        <Show
                          when={state.selectedProjects !== undefined}
                          fallback={
                            <IconButton
                              type="button"
                              variant="ghost-muted"
                              class="shrink-0"
                              icon={<Icon name="plus" />}
                              aria-label={language.t("command.session.new")}
                              title={language.t("command.session.new")}
                              onClick={() => startInProject(groupKey, group())}
                            />
                          }
                        >
                          <input
                            type="checkbox"
                            class="mx-1.5 size-4 shrink-0"
                            aria-label={language.t("sidebar.conversations.projects.selectOne", {
                              project: group().name,
                            })}
                            checked={selectedProjects().includes(groupKey)}
                            onClick={(event) => {
                              selectProject(groupKey, event.shiftKey)
                              event.currentTarget.checked = selectedProjects().includes(groupKey)
                            }}
                          />
                        </Show>
                      </div>
                      <div class="conversation-project-list" data-animated={animated() || undefined}>
                        <For each={shownKeys()}>
                          {(entryKey) => {
                            let row: HTMLDivElement | undefined

                            onCleanup(() => {
                              if (element() === row) setElement(null)
                            })

                            return (
                              <div
                                ref={row}
                                class="conversation-project-row"
                                data-collapsed={closed() || undefined}
                                inert={closed()}
                              >
                                <div>
                                  <ConversationRow entryKey={entryKey} />
                                </div>
                              </div>
                            )
                          }}
                        </For>
                        <Collapse class="conversation-collapse" collapsed={restCollapsed}>
                          <For each={restKeys()}>
                            {(entryKey) => <ConversationRow entryKey={entryKey} />}
                          </For>
                        </Collapse>
                        <Show when={overflowing()}>
                          <button
                            type="button"
                            class="conversation-project-more"
                            aria-expanded={expanded()}
                            onClick={() => setState("expandedProjects", groupKey, !expanded())}
                          >
                            {language.t(expanded() ? "sidebar.conversations.showLess" : "sidebar.conversations.showMore")}
                          </button>
                        </Show>
                      </div>
                    </section>
                  )
                }}
              </For>
            </Collapse>
            <Show when={unassignedKeys().length}>
              <section aria-label={language.t("sidebar.view.project.none")}>
                <div class="conversation-heading group">
                  <button
                    type="button"
                    class="conversation-heading-toggle me-auto min-w-0"
                    aria-expanded={!unassignedClosed()}
                    onClick={() => setPrefs("collapsed", "unassigned", !unassignedClosed())}
                  >
                    <span class="truncate">{language.t("sidebar.view.project.none")}</span>
                    <Icon
                      name={unassignedClosed() ? "phone-chevron-right" : "phone-chevron-down"}
                      classList={{ "shrink-0": true, "rtl:rotate-180": unassignedClosed() }}
                    />
                  </button>
                </div>
                <Collapse class="conversation-collapse" collapsed={unassignedClosed}>
                  <For each={unassignedKeys()}>{(entryKey) => <ConversationRow entryKey={entryKey} />}</For>
                </Collapse>
              </section>
            </Show>
            <Show when={state.searching}>
                <p role="status" class="p-2 text-13-regular text-v2-text-text-muted">
                  {language.t("common.loading")}
                </p>
              </Show>
              <Show when={state.searchFailed}>
                <p role="status" class="p-2 text-13-regular text-v2-text-text-muted">
                  {language.t("sidebar.conversations.search.partial")}
                </p>
              </Show>
              <Show when={!groups().size && !unassignedKeys().length && !pinnedConversationKeys().length && !state.searching && !inbox.loading()}>
                <p class="p-2 text-13-regular text-v2-text-text-muted">
                  {language.t(term() ? "sidebar.conversations.search.empty" : "sidebar.inbox.empty")}
                </p>
              </Show>
            </div>
            {footer()}
          </Portal>
        )}
      </Show>
  )
}
