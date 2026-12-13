import {
  batch,
  createEffect,
  createMemo,
  createSignal,
  For,
  on,
  onCleanup,
  Show,
  untrack,
  type Accessor,
} from "solid-js"
import { createMediaQuery } from "@solid-primitives/media"
import type { MountedSession } from "@opencode/plugin/gui"
import { BuiltinWorkspaceTool } from "@opencode/plugin/gui/builtin"
import { Icon } from "@opencode/ui/icon"
import { IconButton } from "@opencode/ui/icon-button"
import { useLanguage } from "@/runtime/i18n/language"
import { useConversations } from "@/shell/conversations"
import { usePluginHost } from "./host"
import type { Region } from "./panels"
import { createWorkspacePages, WorkspacePageMenu } from "./workspace-pages"
import {
  selectWorkspaceEntry,
  transitionWorkspace,
  type WorkspaceEvent,
  type WorkspaceState,
} from "./workspace-machine"
import "./workspace.css"

export function createWorkspace(input: {
  region: Region
  view: Accessor<MountedSession>
  opened: Accessor<boolean>
  hasProject?: Accessor<boolean>
}) {
  const conversations = useConversations()

  if (!conversations) return
  const storage = conversations.workspace
  const host = usePluginHost()
  const pages = createWorkspacePages()
  const desktop = createMediaQuery("(min-width: 768px)")
  const last = new Map<string, string>()
  const [state, setState] = createSignal<WorkspaceState>({ type: "conversation" })
  const [sidePage, setSidePage] = createSignal<string>()
  const [mountedPages, setMountedPages] = createSignal<string[]>([])

  const tools = createMemo(() =>
    host
      .items(BuiltinWorkspaceTool)
      .filter((tool) => host.builtin(tool.plugin))
      .toSorted((a, b) => a.value.order - b.value.order),
  )

  const active = () => {
    const current = state()

    return current.type === "independent" ? current.key : undefined
  }

  const dispatch = (event: WorkspaceEvent) => setState((previous) => transitionWorkspace(previous, event))
  const page = (key: string) => pages.list().some((item) => item.key === key)

  const rememberPage = (key: string) =>
    setMountedPages((previous) => (previous.includes(key) ? previous : [...previous, key]))

  const openedEntries = createMemo(() => {
    const panes = [input.region.pane("side"), input.region.pane("split")]
    const shown = new Set(panes.flatMap((pane) => pane.keys()))

    // Hidden tabs still loading belong to the strip; entries merely advertised by a provider do not.
    return input.region.entries().filter((entry) => {
      if (shown.has(entry.key)) return true

      return entry.tab.hidden && panes.some((pane) => pane.openFor(entry.plugin).includes(entry.tab.id))
    })
  })

  const selectTool = (key: string, launch = true, persist = true) => {
    const tool = tools().find((item) => item.plugin === key)

    if (!tool?.value.enabled) return

    if (persist) {
      setSidePage(undefined)
      storage.setTool(key)
    }

    const entries = openedEntries().filter((item) => item.plugin === key)
    const selected = input.region.active()
    const previous = last.get(key)

    const existing = selectWorkspaceEntry(entries, selected, previous, [
      input.region.pane("side").active(),
      input.region.pane("split").active(),
    ])

    if (!existing) {
      if (launch) tool.value.open()

      return
    }

    if (existing.key !== selected || input.region.newTab(input.region.paneOf(existing.key)))
      input.region.select(existing.key)
  }

  const open = (key: string | undefined) => {
    if (key === undefined) return back()

    if (!desktop()) return
    batch(() => {
      dispatch({ type: "open", key, previousOpen: input.opened(), previousKey: input.region.active() })

      if (page(key)) rememberPage(key)
      else selectTool(key, true, false)

      if (!storage.tabs().includes(key)) storage.setTabs([...storage.tabs(), key])

      if (!input.opened()) input.region.toggle()
    })
  }

  const back = () => {
    batch(() => {
      const current = state()

      if (current.type !== "independent") return
      const key = storage.tool()

      if (!sidePage() && current.previousKey && openedEntries().some((entry) => entry.key === current.previousKey))
        input.region.select(current.previousKey)
      else if (key && !page(key)) selectTool(key, false)
      dispatch({ type: "back" })

      if (desktop() && !current.previousOpen && input.opened()) input.region.toggle()
    })
  }

  const close = (key: string) => {
    storage.setTabs(storage.tabs().filter((item) => item !== key))

    if (active() === key) back()
    else dispatch({ type: "close", key })

    if (sidePage() !== key) setMountedPages((previous) => previous.filter((item) => item !== key))
  }

  const showSidePage = (key: string) => {
    rememberPage(key)
    setSidePage(key)
    storage.setTool(key)
  }

  const closePage = (key: string) => {
    if (sidePage() === key) {
      setSidePage(undefined)

      if (storage.tool() === key) storage.setTool(undefined)
    }

    if (storage.tabs().includes(key)) close(key)
    setMountedPages((previous) => previous.filter((item) => item !== key))
  }

  createEffect(() => {
    if (!desktop() || !storage.key() || input.hasProject?.() === false) return
    onCleanup(storage.onOpenPage(open))
  })
  createEffect(
    on(
      storage.key,
      () => {
        dispatch({ type: "project.changed" })
        setSidePage(undefined)
        setMountedPages([])
      },
      { defer: true },
    ),
  )
  createEffect(
    on(
      () => input.view().key,
      () => last.clear(),
      { defer: true },
    ),
  )
  createEffect(
    on(
      desktop,
      (wide) => {
        if (!wide && state().type === "independent") back()
      },
      { defer: true },
    ),
  )
  createEffect(
    on(
      input.opened,
      (opened) => {
        // The panel shortcut can also hide the host while it fills the window.
        if (!opened && state().type === "independent") back()
      },
      { defer: true },
    ),
  )
  createEffect(
    on(
      () => openedEntries().length,
      (count, previous) => {
        if (previous && !count && state().type === "independent" && !page(active() ?? "")) back()
      },
      { defer: true },
    ),
  )
  createEffect(
    on(
      input.region.active,
      (key) => {
        if (!key) return
        const entry = input.region.entry(key)

        if (!entry || !tools().some((tool) => tool.plugin === entry.plugin)) return

        if (!openedEntries().some((item) => item.key === key)) return
        last.set(entry.plugin, key)

        if (state().type !== "conversation") return
        setSidePage(undefined)
        storage.setTool(entry.plugin)
      },
      { defer: true },
    ),
  )
  createEffect(
    on(
      [storage.key, storage.ready, input.opened, tools, pages.list],
      ([project, ready, opened, available], _, initialized: string | undefined) => {
        if (!project || !ready || !opened) return undefined

        if (initialized === project || !available.length) return initialized

        return untrack(() => {
          if (state().type !== "conversation") return project
          const key = storage.tool()

          if (key && page(key)) {
            showSidePage(key)

            return project
          }

          const tool =
            available.find((item) => item.plugin === key) ??
            (!key ? available.find((item) => item.value.enabled) : undefined)

          if (!tool?.value.enabled) return initialized

          if (
            (key && tool.value.restore) ||
            !input.region.selected() ||
            openedEntries().some((item) => item.plugin === tool.plugin)
          )
            selectTool(tool.plugin, !!tool.value.restore)

          return project
        })
      },
    ),
  )
  createEffect(() => {
    const existing = new Set(pages.list().map((item) => item.key))
    const removed = mountedPages().filter((key) => !existing.has(key))

    if (!removed.length) return
    batch(() => removed.forEach(closePage))
  })

  const visiblePage = () => {
    const key = active()

    if (!key) return sidePage()

    return page(key) ? key : undefined
  }

  return {
    independent: () => desktop() && state().type === "independent",
    active,
    back,
    toggle: () => {
      if (state().type === "independent") return back()
      input.region.toggle()
    },
    open,
    close,
    tools,
    selected: () => (state().type === "independent" ? active() : (sidePage() ?? input.region.selected()?.plugin)),
    selectTool,
    showSidePage,
    tabs: storage.tabs,
    pages,
    mountedPages,
    pageVisible: () => !!visiblePage(),
    visiblePage,
    closePage,
  }
}

type Workspace = ReturnType<typeof createWorkspace>

export function WorkspaceToolbar(props: { model: Workspace }) {
  const language = useLanguage()

  return (
    <Show when={props.model} keyed>
      {(model) => {
        const expandable = () => {
          const key = model.selected()

          if (model.independent() || !key || model.tabs().includes(key)) return

          if (model.tools().some((tool) => tool.plugin === key && tool.value.enabled)) return key
        }

        return (
          <nav class="workspace-toolbar" aria-label={language.t("workspace.toolbar")} data-scrollable data-focus-scope>
            <For each={model.tools()}>
              {(tool) => (
                <IconButton
                  icon={<Icon name={tool.value.icon} />}
                  variant="ghost-muted"
                  size="large"
                  aria-label={tool.value.title}
                  title={tool.value.title}
                  disabled={!tool.value.enabled}
                  aria-pressed={model.selected() === tool.plugin}
                  onClick={() => (model.independent() ? model.open(tool.plugin) : model.selectTool(tool.plugin))}
                />
              )}
            </For>
            <WorkspacePageMenu
              selected={model.pageVisible()}
              onOpen={(key) => (model.independent() ? model.open(key) : model.showSidePage(key))}
            />
            <span class="flex-1" />
            <Show when={expandable()}>
              {(key) => (
                <IconButton
                  icon={<Icon name="expand" />}
                  variant="ghost-muted"
                  size="large"
                  aria-label={language.t("workspace.openIndependent")}
                  title={language.t("workspace.openIndependent")}
                  onClick={() => model.open(key())}
                />
              )}
            </Show>
            <Show when={model.independent()}>
              <IconButton
                icon={<Icon name={language.direction() === "rtl" ? "arrow-right" : "arrow-left"} />}
                variant="ghost-muted"
                size="large"
                aria-label={language.t("workspace.back")}
                title={language.t("workspace.back")}
                onClick={model.back}
              />
            </Show>
          </nav>
        )
      }}
    </Show>
  )
}

export function WorkspaceTabs(props: { model: Workspace }) {
  const language = useLanguage()

  return (
    <Show when={props.model} keyed>
      {(model) => {
        const tool = (key: string) => model.tools().find((item) => item.plugin === key)?.value
        const title = (key: string) => tool(key)?.title ?? model.pages.list().find((item) => item.key === key)?.title
        const tabs = createMemo(() => model.tabs().filter((key) => title(key)))

        return (
          <Show when={tabs().length}>
            <nav class="workspace-tabs" aria-label={language.t("titlebar.tabs")} data-focus-scope data-scrollable>
              <button type="button" aria-pressed={!model.independent()} onClick={model.back}>
                <Icon name="comment" />
                {language.t("workspace.conversation")}
              </button>
              <For each={tabs()}>
                {(key) => (
                  <div class="workspace-tab" data-selected={model.active() === key || undefined}>
                    <button
                      type="button"
                      aria-pressed={model.active() === key}
                      disabled={tool(key)?.enabled === false}
                      onClick={() => model.open(key)}
                    >
                      <Icon name={tool(key)?.icon ?? "puzzle"} />
                      <bdi class="truncate">{title(key)}</bdi>
                    </button>
                    <IconButton
                      icon={<Icon name="close" />}
                      variant="ghost-muted"
                      size="small"
                      aria-label={language.t("common.closeTab")}
                      title={language.t("common.closeTab")}
                      onClick={() => model.close(key)}
                    />
                  </div>
                )}
              </For>
            </nav>
          </Show>
        )
      }}
    </Show>
  )
}

export function WorkspacePages(props: { model: Workspace }) {
  return (
    <Show when={props.model} keyed>
      {(model) => (
        <For each={model.mountedPages()}>
          {(key) => (
            <div
              class="workspace-page"
              hidden={model.visiblePage() !== key}
              inert={model.visiblePage() !== key || undefined}
            >
              {model.pages.render(key, () => model.closePage(key))}
            </div>
          )}
        </For>
      )}
    </Show>
  )
}
