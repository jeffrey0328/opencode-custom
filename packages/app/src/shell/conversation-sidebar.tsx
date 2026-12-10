import { createEffect, createMemo, For, onCleanup, Show } from "solid-js"
import { createStore, produce } from "solid-js/store"
import { Portal } from "solid-js/web"
import { Schema } from "effect"
import { useDialog } from "@opencode/ui/context/dialog"
import { Icon } from "@opencode/ui/icon"
import { IconButton } from "@opencode/ui/icon-button"
import { Loader } from "@opencode/ui/loader"
import { Menu } from "@opencode/ui/menu"
import { MenuScroll } from "@opencode/ui/menu-scroll"
import { displayName } from "@opencode/ui/project-avatar"
import { Updater } from "@opencode/plugin/gui/updater"
import { useLanguage } from "@/runtime/i18n/language"
import { Persistence } from "@/runtime/persistence/schema"
import { Persist, persisted } from "@/runtime/persistence/storage"
import { createIpcClients } from "@/runtime/plugin/ipc"
import { usePlatform } from "@/runtime/platform/platform"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { useSettingsCommand } from "@/settings/command"
import { useSettings } from "@/settings/model"
import { useCommand } from "@/shell/commands/command"
import { compareConversations } from "@/shell/conversation-order"
import { SidebarToggle } from "@/shell/sidebar-toggle"
import { useTabs } from "@/shell/tabs/tabs"
import { RailItems, useTitlebarItems } from "@/runtime/plugin/titlebar-items"
import { createSessionInbox, inboxArchived, type InboxEntry } from "@/shell/titlebar/inbox-model"
import { DeleteInboxSessionDialog } from "@/shell/titlebar/inbox"
import { reorderPins } from "@/shell/titlebar/recent-sessions-model"
import { sessionTitle } from "@/session/title"
import { pathKey } from "@/workspaces/path-key"
import { useDirectoryPicker } from "@/workspaces/selection/picker"

const SidebarPreferences = Persistence.struct({
  order: Schema.Literals(["updated", "created", "attention"]),
  collapsed: Persistence.record(Schema.Boolean),
  seenRequests: Persistence.record(Schema.Array(Schema.String)),
  seenCompletions: Persistence.record(Schema.Number),
  pinnedProjects: Persistence.array(Schema.String),
  pinnedSessions: Persistence.array(Schema.String),
  closedProjects: Persistence.record(Schema.String),
})

type PinList = "pinnedProjects" | "pinnedSessions"

type ConversationGroup = {
  name: string
  server: ServerConnection.Key
  directory: string
  keys: string[]
}

const groupKey = (server: ServerConnection.Key, directory: string) => `${server}\0${pathKey(directory)}`

const pinFormat = (list: PinList) => `application/x-opencode-sidebar-${list.toLowerCase()}`

function projectDirectory(entry: InboxEntry) {
  return entry.ctx.projects.forSession(entry.session)?.worktree ?? entry.session.location.directory
}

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

// A collapsed project still shows the conversations that need the user: waiting on a decision or an answer, or an
// unread failure or completion.
const collapsedVisible = new Set(["approval", "input", "failed", "done"])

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

function ConversationUpdateButton() {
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
    <IconButton
      type="button"
      variant={available() ? "ghost" : "ghost-muted"}
      size="large"
      class="relative"
      icon={
        <>
          <Show when={!busy()} fallback={<Loader />}>
            <Icon name="download" />
          </Show>
          <Show when={available()}>
            <span
              class="pointer-events-none absolute -top-0.5 -end-0.5 size-[7px] rounded-full bg-v2-background-bg-accent"
              aria-hidden="true"
            />
          </Show>
        </>
      }
      aria-label={label()}
      title={label()}
      aria-busy={busy() || undefined}
      disabled={busy()}
      onClick={() => command.trigger(available() ? "updater.install" : "updater.check")}
    />
  )
}

export function ConversationSidebar(props: { mount?: HTMLElement }) {
  const language = useLanguage()
  const settings = useSettings()
  const command = useCommand()
  const dialog = useDialog()
  const servers = useServers()
  const global = useGlobal()
  const tabs = useTabs()
  const pickDirectory = useDirectoryPicker()
  const openSettings = useSettingsCommand()
  const inbox = createSessionInbox({ all: true, archived: true })
  const titlebarItems = useTitlebarItems()

  const [prefs, setPrefs, , ready] = persisted(Persist.global("conversation-sidebar"), SidebarPreferences, {
    order: "updated",
    collapsed: {},
    seenRequests: {},
    seenCompletions: {},
    pinnedProjects: [],
    pinnedSessions: [],
    closedProjects: {},
  })

  const [state, setState] = createStore<{
    archived: boolean
    query: string
    matches: Record<string, boolean>
    searching: boolean
    searchFailed: boolean
    searchCollapsed: Record<string, boolean>
    selectedProjects: string[] | undefined
    selectionAnchor: string | undefined
  }>({
    archived: false,
    query: "",
    matches: {},
    searching: false,
    searchFailed: false,
    searchCollapsed: {},
    selectedProjects: undefined,
    selectionAnchor: undefined,
  })

  let searchField: HTMLInputElement | undefined

  const title = (entry: InboxEntry) => sessionTitle(entry.session.title) ?? language.t("command.session.new")

  const requestIDs = (entry: InboxEntry) => {
    if (entry.status !== "approval" && entry.status !== "input") return []

    return [inbox.permission(entry)?.id, inbox.form(entry)?.id].filter((id): id is string => !!id)
  }

  const completionSeen = (entry: InboxEntry) =>
    entry.session.time.idle !== undefined && prefs.seenCompletions[entry.key] === entry.session.time.idle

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

    if (!ready() || !entry) return
    // Follow the main route so opening a session by any entry point clears the same notifications.
    markSeen(entry)
  })

  const open = (entry: InboxEntry) => {
    markSeen(entry)
    inbox.open(entry)
  }

  const notifications = createMemo(() =>
    inbox.entries().filter((entry) => {
      if (inbox.selected(entry) || inboxArchived(entry)) return false

      if (entry.status === "done") return !completionSeen(entry)

      return requestIDs(entry).some((id) => !prefs.seenRequests[entry.key]?.includes(id))
    }),
  )

  const term = createMemo(() => state.query.trim().toLowerCase())

  const inScope = createMemo(() =>
    inbox
      .entries()
      .filter(
        (entry) =>
          inboxArchived(entry) === state.archived &&
          prefs.closedProjects[groupKey(entry.server, projectDirectory(entry))] === undefined,
      ),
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
      const directory = project?.worktree ?? entry.session.location.directory
      const key = groupKey(entry.server, directory)
      const current = grouped.get(key)

      if (current) {
        if (!isPinned) current.keys.push(entry.key)
        continue
      }

      grouped.set(key, {
        name: project ? displayName(project) : directory,
        server: entry.server,
        directory,
        keys: isPinned ? [] : [entry.key],
      })
    }

    // Projects with no conversations still need a place to start their first one.
    if (!state.archived && !query) {
      for (const connection of servers.visible) {
        const server = ServerConnection.key(connection)

        for (const project of global.serverCtx(server)?.projects.list() ?? []) {
          const key = groupKey(server, project.worktree)

          if (grouped.has(key) || prefs.closedProjects[key] !== undefined) continue
          grouped.set(key, { name: displayName(project), server, directory: project.worktree, keys: [] })
        }
      }
    }

    return grouped
  })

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

  const openProject = () => {
    const preferred = tabs.lastTarget()?.server
    const connection = servers.visible.find((item) => ServerConnection.key(item) === preferred) ?? servers.visible[0]

    if (!connection) return
    const server = ServerConnection.key(connection)
    const ctx = global.serverCtx(server)

    if (!ctx) return
    pickDirectory({
      server: connection,
      title: language.t("session.new.project.new"),
      onSelect(result) {
        const directory = Array.isArray(result) ? result[0] : result

        if (!directory) return
        void ctx.projects.add(directory).then((project) => {
          if (!project) return
          const key = groupKey(server, project.worktree)

          setPrefs(
            "closedProjects",
            produce((closed) => {
              delete closed[groupKey(server, directory)]
              delete closed[key]
            }),
          )
          setState({ query: "", archived: false })
          setPrefs("collapsed", `false:${key}`, false)
        })
      },
    })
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
          {language.t(index() < 0 ? `${label}.pin` : `${label}.unpin`)}
        </Menu.Item>
        <Show when={index() > 0}>
          <Menu.Item onSelect={() => movePin(list, keys(), key, visible()[index() - 1], false)}>
            {language.t("sidebar.recent.moveUp")}
          </Menu.Item>
        </Show>
        <Show when={index() >= 0 && index() < visible().length - 1}>
          <Menu.Item onSelect={() => movePin(list, keys(), key, visible()[index() + 1], true)}>
            {language.t("sidebar.recent.moveDown")}
          </Menu.Item>
        </Show>
      </>
    )
  }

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
      id: "conversation-sidebar.search",
      title: language.t("command.session.search"),
      hidden: true,
      onSelect: () => {
        settings.appearance.setSidebarOpen(true)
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

  function ConversationRow(props: { entryKey: string; pinned?: boolean }) {
    const entry = () => inbox.byKey().get(props.entryKey)!
    const dot = () => status(entry())

    return (
      <Menu.Context modal={false}>
        <Menu.Context.Trigger
          as="button"
          type="button"
          aria-current={inbox.selected(entry()) ? "page" : undefined}
          draggable={!!props.pinned}
          onDragStart={(event: DragEvent) => dragPin("pinnedSessions", props.entryKey, event)}
          onDragOver={(event: DragEvent) => allowPinDrop("pinnedSessions", props.entryKey, event)}
          onDrop={(event: DragEvent & { currentTarget: HTMLElement }) =>
            dropPin("pinnedSessions", pinnedConversationKeys(), props.entryKey, event, event.currentTarget)
          }
          class="flex h-8 w-full items-center gap-2 rounded-md pe-1.5 ps-4 text-start text-13-regular text-v2-text-text-base hover:bg-v2-overlay-simple-overlay-hover aria-current:bg-v2-overlay-simple-overlay-pressed"
          onClick={() => open(entry())}
        >
          <Show when={dot() === "ready" ? undefined : dot()}>
            {(visible) => (
              <span
                class="size-2 shrink-0 rounded-full"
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
          <span class="truncate" title={title(entry())}>
            {title(entry())}
          </span>
        </Menu.Context.Trigger>
        <Menu.Context.Portal>
          <Menu.Context.Content>
            {pinMenu("pinnedSessions", props.entryKey, pinnedConversationKeys)}
            <Menu.Item
              onSelect={() => void (inboxArchived(entry()) ? inbox.unarchive(entry()) : inbox.archive(entry()))}
            >
              {language.t(inboxArchived(entry()) ? "command.session.unarchive" : "command.session.archive")}
            </Menu.Item>
            <Menu.Item
              onSelect={() => {
                const target = entry()
                void dialog.show(() => (
                  <DeleteInboxSessionDialog title={target.session.title} onConfirm={() => void inbox.remove(target)} />
                ))
              }}
            >
              {language.t("command.session.delete")}
            </Menu.Item>
          </Menu.Context.Content>
        </Menu.Context.Portal>
      </Menu.Context>
    )
  }

  return (
    <>
      <nav
        class="relative z-20 flex w-10 shrink-0 flex-col items-center gap-1.5 border-e border-v2-border-border-muted pt-1 pb-2"
        aria-label={language.t("sidebar.sessions")}
      >
        <SidebarToggle />
        <Menu gutter={6} placement="right-start">
          <Menu.Trigger
            as={IconButton}
            type="button"
            variant="ghost-muted"
            size="large"
            class="relative"
            icon={
              <>
                <Icon name="notifications" />
                <Show when={notifications().length}>
                  <span
                    class="absolute end-0 top-0 rounded-full bg-v2-background-bg-base px-0.5 text-[10px] text-v2-text-text-base"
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
            <Menu.Content class="w-64">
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
          icon={<Icon name="clock" />}
          aria-label={language.t("automations.title")}
          title={language.t("automations.title")}
          onClick={() => command.trigger("automations.open")}
        />
        <ConversationUpdateButton />
        <RailItems items={titlebarItems} />
        <IconButton
          type="button"
          variant="ghost-muted"
          size="large"
          icon={<Icon name="settings-gear" />}
          aria-label={language.t("sidebar.settings")}
          title={language.t("sidebar.settings")}
          onClick={openSettings}
        />
      </nav>
      <Show when={props.mount} keyed>
        {(mount) => (
          <Portal mount={mount} ref={(element) => (element.className = "flex size-full min-h-0 flex-col")}>
            <h2 class="px-1 py-2 text-13-medium text-v2-text-text-base">{language.t("sidebar.sessions")}</h2>
            <div class="flex items-center gap-1">
              <input
                ref={searchField}
                type="search"
                value={state.query}
                aria-label={language.t("sidebar.conversations.search")}
                placeholder={language.t("sidebar.conversations.search")}
                class="h-8 min-w-0 flex-1 rounded-md border border-v2-border-border-muted bg-v2-background-bg-base px-2 text-13-regular outline-offset-[-2px]"
                onInput={(event) => setState("query", event.currentTarget.value)}
              />
              <Menu gutter={4} placement="bottom-end">
                <Menu.Trigger
                  as={IconButton}
                  type="button"
                  variant="ghost-muted"
                  icon={<Icon name="plus" />}
                  aria-label={language.t("sidebar.conversations.new")}
                  title={language.t("sidebar.conversations.new")}
                  onPointerDown={(event) => {
                    // The opening press must end on the trigger, even if the pointer moves over an option.
                    if (event.pointerType === "mouse" && event.button === 0)
                      event.currentTarget.setPointerCapture(event.pointerId)
                  }}
                />
                <Menu.Portal>
                  <Menu.Content>
                    <Menu.Item onSelect={() => command.trigger("tab.new")}>
                      <Icon name="plus" />
                      {language.t("command.session.new")}
                    </Menu.Item>
                    <Menu.Item onSelect={openProject}>
                      <Icon name="folder-add-left" />
                      {language.t("session.new.project.new")}
                    </Menu.Item>
                  </Menu.Content>
                </Menu.Portal>
              </Menu>
            </div>
            <div class="my-1 flex items-center gap-1">
              <For each={[false, true]}>
                {(archived) => (
                  <button
                    type="button"
                    class="rounded-md p-1.5 text-13-regular text-v2-text-text-muted hover:bg-v2-overlay-simple-overlay-hover aria-pressed:bg-v2-overlay-simple-overlay-pressed aria-pressed:text-v2-text-text-base"
                    aria-pressed={state.archived === archived}
                    onClick={() => setState("archived", archived)}
                  >
                    {language.t(archived ? "sidebar.inbox.section.archived" : "sidebar.conversations.active")}
                  </button>
                )}
              </For>
              <Menu gutter={4} placement="bottom-end">
                <Menu.Trigger
                  as={IconButton}
                  type="button"
                  variant="ghost-muted"
                  class="ms-auto"
                  icon={<Icon name="outline-dots" />}
                  aria-label={language.t("sidebar.conversations.projects.manage")}
                  title={language.t("sidebar.conversations.projects.manage")}
                />
                <Menu.Portal>
                  <Menu.Content>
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
                  <Menu.Content>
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
            <div
              class="min-h-0 flex-1 overflow-y-auto pe-1"
              data-scrollable
              aria-busy={state.searching || inbox.loading()}
            >
              <Show when={pinnedConversationKeys().length}>
                <section class="mb-2" aria-label={language.t("sidebar.conversations.pinned")}>
                  <h3 class="flex h-8 items-center gap-1.5 px-1.5 text-13-medium text-v2-text-text-muted">
                    <Icon name="pin" class="shrink-0" />
                    {language.t("sidebar.conversations.pinned")}
                  </h3>
                  <For each={pinnedConversationKeys()}>
                    {(entryKey) => <ConversationRow entryKey={entryKey} pinned />}
                  </For>
                </section>
              </Show>
              <For each={projectKeys()}>
                {(groupKey) => {
                  const group = () => groups().get(groupKey)!
                  const key = () => `${state.archived}:${groupKey}`
                  const closed = () => (term() ? state.searchCollapsed[groupKey] : prefs.collapsed[key()])

                  const shownKeys = createMemo(() => {
                    if (!closed()) return group().keys

                    return group().keys.filter((entryKey) => {
                      const entry = inbox.byKey().get(entryKey)

                      return !!entry && collapsedVisible.has(status(entry))
                    })
                  })

                  return (
                    <section class="mb-2">
                      <div class="flex items-center gap-1" role="group" aria-label={group().name}>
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
                            class="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-md px-1.5 text-start text-13-medium text-v2-text-text-muted hover:bg-v2-overlay-simple-overlay-hover"
                            onClick={(event: MouseEvent) => {
                              if (state.selectedProjects !== undefined) return selectProject(groupKey, event.shiftKey)

                              if (term()) return setState("searchCollapsed", groupKey, !closed())
                              setPrefs("collapsed", key(), !closed())
                            }}
                          >
                            <Icon name={closed() ? "chevron-right" : "chevron-down"} class="shrink-0" />
                            <span class="truncate" title={group().name}>
                              {group().name}
                            </span>
                            <Show when={prefs.pinnedProjects.includes(groupKey)}>
                              <Icon name="pin" class="shrink-0" aria-label={language.t("sidebar.recent.pinned")} />
                            </Show>
                          </Menu.Context.Trigger>
                          <Menu.Context.Portal>
                            <Menu.Context.Content>
                              {pinMenu("pinnedProjects", groupKey, projectKeys)}
                              <Menu.Separator />
                              <Menu.Item onSelect={() => closeProjects([groupKey])}>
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
                      <For each={shownKeys()}>{(entryKey) => <ConversationRow entryKey={entryKey} />}</For>
                    </section>
                  )
                }}
              </For>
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
              <Show when={!groups().size && !pinnedConversationKeys().length && !state.searching && !inbox.loading()}>
                <p class="p-2 text-13-regular text-v2-text-text-muted">
                  {language.t(term() ? "sidebar.conversations.search.empty" : "sidebar.inbox.empty")}
                </p>
              </Show>
            </div>
          </Portal>
        )}
      </Show>
    </>
  )
}
