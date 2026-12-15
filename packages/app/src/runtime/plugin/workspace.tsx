import {
  batch,
  createEffect,
  createMemo,
  createSignal,
  For,
  on,
  onCleanup,
  onMount,
  Show,
  untrack,
  type Accessor,
} from "solid-js"
import { createMediaQuery } from "@solid-primitives/media"
import type { MountedSession } from "@opencode/plugin/gui"
import { BuiltinWorkspaceTool } from "@opencode/plugin/gui/builtin"
import { Icon, type IconProps } from "@opencode/ui/icon"
import { IconButton } from "@opencode/ui/icon-button"
import { Menu } from "@opencode/ui/menu"
import { MenuScroll } from "@opencode/ui/menu-scroll"
import { useLanguage } from "@/runtime/i18n/language"
import { useConversations } from "@/shell/conversations"
import { usePluginHost } from "./host"
import { createPageVisibility } from "./page-visibility"
import { createSessionPanelMenuEntries } from "./panel-menu"
import type { Region } from "./panels"
import { createWorkspacePages } from "./workspace-pages"
import {
  selectWorkspaceEntry,
  transitionWorkspace,
  type WorkspaceEvent,
  type WorkspaceState,
} from "./workspace-machine"
import "./workspace.css"

/** One page the workspace can show: a built-in tool, a plugin's full page, or a plugin's entry in the side region. */
type WorkspaceChoice = {
  readonly key: string
  readonly title: string
  readonly icon: IconProps["name"]
  readonly enabled: boolean
  readonly kind: "tool" | "page" | "panel"
}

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
  // A manual open starts on the chooser, so a tool is chosen on purpose rather than restored by habit.
  const [choosing, setChoosing] = createSignal(false)
  // The chooser's "Extensions" group is folded until opened, so its pages never crowd the tools.
  const [extOpen, setExtOpen] = createSignal(false)

  const tools = createMemo(() =>
    host
      .items(BuiltinWorkspaceTool)
      .filter((tool) => host.builtin(tool.plugin))
      .toSorted((a, b) => a.value.order - b.value.order),
  )

  // What other plugins add to the side region's + menu. Built-in plugins' items are the tools above.
  const panelMenu = createSessionPanelMenuEntries()
  const visibility = createPageVisibility()

  const extensions = createMemo(() =>
    panelMenu().filter((entry) => {
      const plugin = entry.key.slice(0, entry.key.indexOf(":"))

      return !host.builtin(plugin) && visibility.visiblePlugin(plugin)
    }),
  )

  const choices = createMemo<WorkspaceChoice[]>(() => [
    ...tools().map((tool) => ({
      key: tool.plugin,
      title: tool.value.title,
      icon: tool.value.icon,
      enabled: tool.value.enabled,
      kind: "tool" as const,
    })),
    // Full pages open across the main area from the left sidebar; the side region lists only panel entries.
    ...pages.list().map((page) => ({
      key: page.key,
      title: page.title,
      icon: "puzzle" as const,
      enabled: true,
      kind: "page" as const,
    })),
    ...extensions().map((entry) => ({
      key: entry.key,
      title: entry.item.title,
      icon: entry.item.icon ?? ("puzzle" as const),
      enabled: true,
      kind: "panel" as const,
    })),
  ])

  const active = () => {
    const current = state()

    return current.type === "independent" ? current.key : undefined
  }

  const dispatch = (event: WorkspaceEvent) => setState((previous) => transitionWorkspace(previous, event))
  const page = (key: string) => pages.list().some((item) => item.key === key)

  // A tool chosen from the current tab's switch menu replaces that tab once the new tool's entry appears.
  type PendingReplace = {
    readonly oldKey: string
    readonly oldPlugin: string
    readonly oldId: string
    readonly plugin: string
    readonly before: readonly string[]
  }

  const [pendingReplace, setPendingReplace] = createSignal<PendingReplace>()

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
    setPendingReplace(undefined)
    setChoosing(false)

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
    const choice = choices().find((item) => item.key === key)

    if (!choice?.enabled) return
    setPendingReplace(undefined)
    batch(() => {
      setChoosing(false)
      dispatch({ type: "open", key, previousOpen: input.opened(), previousKey: input.region.active() })

      if (page(key)) rememberPage(key)
      else selectTool(key, true, false)

      if (!storage.tabs().includes(key)) storage.setTabs([...storage.tabs(), key])

      if (!input.opened()) input.region.toggle()
    })
  }

  /** Opens the side tool's page across the main area. */
  const detach = (key: string | undefined) => {
    if (key === undefined) return

    open(key)
  }

  /** Opens the chooser itself across the main area, for a side tab that has not selected a tool yet. */
  const detachChooser = () => {
    if (!desktop()) return

    batch(() => {
      dispatch({ type: "open", key: "", previousOpen: input.opened(), previousKey: input.region.active() })
      setChoosing(true)

      if (!input.opened()) input.region.toggle()
    })
  }

  /** Gives an independent page back to the side region, which stays open beside the conversation. */
  const dock = () => {
    const current = state()

    if (current.type !== "independent") return

    batch(() => {
      const key = current.key

      if (!key) {
        setChoosing(true)
        dispatch({ type: "back" })

        if (!input.opened()) input.region.toggle()

        return
      }

      setChoosing(false)

      if (page(key)) showSidePage(key)
      else selectTool(key, false)
      dispatch({ type: "back" })

      if (!input.opened()) input.region.toggle()
    })
  }

  const back = () => {
    setPendingReplace(undefined)
    batch(() => {
      const current = state()

      setChoosing(false)
      setExtOpen(false)

      if (current.type !== "independent") return
      const key = storage.tool()
      const chooserOnly = !current.key

      if (chooserOnly) {
        if (current.previousKey && openedEntries().some((entry) => entry.key === current.previousKey))
          input.region.select(current.previousKey)
        else if (current.previousOpen) setChoosing(true)
      } else if (!sidePage() && current.previousKey && openedEntries().some((entry) => entry.key === current.previousKey))
        input.region.select(current.previousKey)
      else if (key && !page(key)) selectTool(key, false)
      dispatch({ type: "back" })

      if (desktop() && !current.previousOpen && input.opened()) input.region.toggle()
    })
  }

  /**
   * Runs a plugin's + menu item from the chooser. The tab it opens joins the strip beside the others, as the New tab
   * view's rows do; the chooser stays until that tab selects itself.
   */
  const launch = (key: string) => {
    const entry = extensions().find((item) => item.key === key)

    if (!entry) return

    batch(() => {
      setPendingReplace(undefined)
      setExtOpen(false)
      setSidePage(undefined)

      if (state().type === "independent") dispatch({ type: "back" })

      if (!input.opened()) input.region.toggle()
      entry.item.run()
    })
  }

  /** Chooses the side region's page from the chooser, opening a tab when the tool has none yet. */
  const choose = (key: string) => {
    const choice = choices().find((item) => item.key === key)

    if (!choice?.enabled) return

    if (choice.kind === "panel") return launch(key)

    if (state().type === "independent") return open(key)

    setPendingReplace(undefined)
    setChoosing(false)
    setExtOpen(false)

    if (choice.kind === "page") showSidePage(key)
    else selectTool(key)
  }

  /**
   * Switches the current tool tab to another tool in place: an existing tab of that tool is selected and the current
   * tab closed into "Recently closed"; a new one replaces the current tab once its panel entry appears.
   */
  const switchTool = (key: string) => {
    const choice = choices().find((item) => item.key === key)

    if (!choice?.enabled) return

    if (choice.kind === "panel") return launch(key)

    if (state().type === "independent") return open(key)

    setChoosing(false)
    setExtOpen(false)

    if (choice.kind === "page") {
      setPendingReplace(undefined)

      return showSidePage(key)
    }

    const old = input.region.selected()
    const oldIsTool = !!old && tools().some((tool) => tool.plugin === old.plugin)

    if (!oldIsTool) return selectTool(key)

    if (old.plugin === key) {
      setPendingReplace(undefined)
      setSidePage(undefined)
      storage.setTool(key)

      return
    }

    const tool = tools().find((item) => item.plugin === key)

    if (!tool?.value.enabled) return

    setSidePage(undefined)
    storage.setTool(key)

    const entries = openedEntries().filter((item) => item.plugin === key)

    const existing = selectWorkspaceEntry(entries, input.region.active(), last.get(key), [
      input.region.pane("side").active(),
      input.region.pane("split").active(),
    ])

    if (existing) {
      batch(() => {
        setPendingReplace(undefined)
        input.region.close(old.key)

        if (existing.key !== input.region.active() || input.region.newTab(input.region.paneOf(existing.key)))
          input.region.select(existing.key)
      })

      return
    }

    const before = input.region.openFor(key)
    batch(() => {
      setPendingReplace({
        oldKey: old.key,
        oldPlugin: old.plugin,
        oldId: old.tab.id,
        plugin: key,
        before,
      })
      tool.value.open()
    })
  }

  /** Dismisses the chooser and its tab, folding the region away when it was the last tab. */
  const dismissChooser = () => {
    if (!choosing()) return

    if (state().type === "independent") return back()

    batch(() => {
      setChoosing(false)
      setExtOpen(false)

      const id = input.region.shownNewTab("side")

      if (id) input.region.dismissNewTab(id)
      else if (input.opened()) input.region.toggle()
    })
  }

  /** Opens the side region on its chooser, alongside any tabs it kept from before. */
  const openSide = () => {
    if (!desktop()) return

    batch(() => {
      setChoosing(true)
      setExtOpen(false)

      if (input.region.shownNewTab("side") === undefined) input.region.openNewTab("side")

      if (!input.opened()) input.region.toggle()
    })
  }

  // Closing the chooser's temporary tab from the strip leaves the tool head describing the tab underneath again.
  createEffect(() => {
    if (state().type === "independent" || !choosing()) return

    if (input.region.shownNewTab("side") !== undefined) return

    setChoosing(false)
    setExtOpen(false)
  })

  // Escape folds the chooser's Extensions group first, then leaves the page or closes the temporary tab. An open
  // menu or dialog takes Escape first.
  createEffect(() => {
    if (!desktop()) return

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) return

      if (document.querySelector('[role="menu"], [role="dialog"], [aria-modal="true"], dialog[open]')) return

      if (extOpen()) {
        event.preventDefault()
        setExtOpen(false)

        return
      }

      if (state().type === "independent") {
        event.preventDefault()
        back()

        return
      }

      if (!input.opened()) return

      if (choosing()) {
        event.preventDefault()
        dismissChooser()

        return
      }

      const pageKey = sidePage()

      if (pageKey) {
        event.preventDefault()
        closePage(pageKey)

        return
      }

      const id = input.region.shownNewTab("side")

      if (!id) return
      event.preventDefault()
      input.region.dismissNewTab(id)
    }

    window.addEventListener("keydown", onKeyDown)
    onCleanup(() => window.removeEventListener("keydown", onKeyDown))
  })

  const close = (key: string) => {
    storage.setTabs(storage.tabs().filter((item) => item !== key))

    if (active() === key) back()
    else dispatch({ type: "close", key })

    if (sidePage() !== key) setMountedPages((previous) => previous.filter((item) => item !== key))
  }

  const showSidePage = (key: string) => {
    setPendingReplace(undefined)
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
        batch(() => {
          dispatch({ type: "project.changed" })
          setSidePage(undefined)
          setMountedPages([])
          setChoosing(false)
          setExtOpen(false)
          setPendingReplace(undefined)
        })
      },
      { defer: true },
    ),
  )
  // A switch that had to launch a tool waits for its panel entry, then swaps the old tab's stored key in place.
  createEffect(() => {
    const pending = pendingReplace()

    if (!pending) return

    if (!input.region.openFor(pending.oldPlugin).includes(pending.oldId)) {
      setPendingReplace(undefined)

      return
    }

    const added = input.region
      .openFor(pending.plugin)
      .filter((id) => !pending.before.includes(id))
      .map((id) => `${pending.plugin}:${id}`)
      .filter((key) => !!input.region.entry(key))

    if (!added.length) return
    const next = added.find((key) => key === input.region.active()) ?? added.at(-1)!
    batch(() => {
      setPendingReplace(undefined)
      input.region.replace(pending.oldKey, next)
    })
  })
  // A manual open shows the chooser; the first mount restores the stored tool instead.
  createEffect(
    on(
      input.opened,
      (opened) => {
        if (opened) return

        setChoosing(false)
        setExtOpen(false)
      },
      { defer: true },
    ),
  )
  createEffect(
    on(
      () => input.view().key,
      () => {
        last.clear()
        setPendingReplace(undefined)
      },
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
          if (state().type !== "conversation" || choosing()) return project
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
    if (choosing()) return undefined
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

      if (!input.opened()) return openSide()
      input.region.toggle()
    },
    open,
    detach,
    detachChooser,
    dock,
    close,
    tools,
    sideToolbar: () => {
      if (state().type === "independent" || choosing()) return true
      const entry = input.region.entry(input.region.pane("side").active() ?? "")

      return !tools().find((tool) => tool.plugin === entry?.plugin)?.value.hideSideToolbar
    },
    choices,
    choosing,
    choose,
    switchTool,
    dismissChooser,
    extOpen,
    toggleExt: () => setExtOpen((open) => !open),
    selected: () => {
      if (choosing()) return undefined

      if (state().type === "independent") return active()

      // A New tab view covers the tab under it, so the tool head describes the chooser, not that tab.
      if (input.region.shownNewTab("side") !== undefined) return undefined

      return sidePage() ?? input.region.selected()?.plugin
    },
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

type WorkspaceModel = NonNullable<Workspace>

export function WorkspaceToolbar(props: { model: Workspace }) {
  const language = useLanguage()

  return (
    <Show when={props.model} keyed>
      {(model) => {
        const current = () => {
          const key = model.selected()

          return key ? model.choices().find((item) => item.key === key) : undefined
        }

        // A tab with no tool head (a plugin's own tab) would leave a bar holding only the open-in-page button.
        const shown = () => model.independent() || model.choosing() || !!current()

        return (
          <Show when={shown()}>
          <nav
            class="workspace-toolbar"
            aria-label={language.t("workspace.toolbar")}
            data-focus-scope
            data-independent={model.independent() || undefined}
          >
            <Show
              when={model.independent()}
              fallback={
                <>
                  {/* The chooser has no title of its own: only a tool head names what is open. Its top-right action
                      opens the page full size; the strip's end button closes the panel. */}
                  <Show when={!model.choosing() && current()}>
                    {(choice) => <WorkspaceSwitchMenu model={model} choice={choice()} />}
                  </Show>
                  <span class="flex-1" />
                  <IconButton
                    icon={<Icon name="expand" />}
                    variant="ghost-muted"
                    size="large"
                    aria-label={language.t("workspace.openIndependent")}
                    title={language.t("workspace.openIndependent")}
                    onClick={() =>
                      model.selected() ? model.detach(model.selected()) : model.detachChooser()
                    }
                  />
                </>
              }
            >
              <button type="button" class="workspace-back" onClick={model.back}>
                <Icon name={language.direction() === "rtl" ? "arrow-right" : "arrow-left"} />
                <span>{language.t("workspace.back")}</span>
              </button>
              <bdi class="workspace-topic truncate">
                {model.choosing() ? language.t("session.tab.new") : current()?.title}
              </bdi>
              <span class="flex-1" />
              <IconButton
                icon={<Icon name="layout-right" />}
                variant="ghost-muted"
                size="large"
                aria-label={language.t("workspace.dock")}
                title={language.t("workspace.dock")}
                onClick={model.dock}
              />
            </Show>
          </nav>
          </Show>
        )
      }}
    </Show>
  )
}

function WorkspaceSwitchMenu(props: { model: WorkspaceModel; choice: WorkspaceChoice }) {
  const language = useLanguage()
  const [open, setOpen] = createSignal(false)

  return (
    <Menu placement="bottom-start" gutter={7} open={open()} onOpenChange={setOpen}>
      <Menu.Trigger
        class="workspace-switch"
        aria-label={language.t("workspace.switchToolNamed", { tool: props.choice.title })}
      >
        <Icon name={props.choice.icon} />
        <bdi class="truncate">{props.choice.title}</bdi>
        <Icon name="chevron-down" />
      </Menu.Trigger>
      <Menu.Portal>
        <WorkspaceChoices
          model={props.model}
          selected={() => props.model.selected()}
          onChoose={(key) => {
            setOpen(false)
            props.model.switchTool(key)
          }}
        />
      </Menu.Portal>
    </Menu>
  )
}

function WorkspaceChoices(props: {
  model: WorkspaceModel
  selected: () => string | undefined
  onChoose: (key: string) => void
}) {
  const language = useLanguage()

  return (
    <Menu.Content class="bean-flyout bean-flyout-extensions workspace-switch-menu">
      <MenuScroll viewportClass="p-[7px] pt-0">
        <Menu.Group>
          <Menu.GroupLabel>{language.t("workspace.tools")}</Menu.GroupLabel>
          <For each={props.model.choices().filter((item) => item.kind === "tool")}>
            {(choice) => (
              <Menu.CheckboxItem
                checked={props.selected() === choice.key}
                disabled={!choice.enabled}
                onSelect={() => props.onChoose(choice.key)}
              >
                <Icon name={choice.icon} />
                <span class="truncate">{choice.title}</span>
              </Menu.CheckboxItem>
            )}
          </For>
        </Menu.Group>
        <Show when={props.model.choices().some((item) => item.kind === "panel")}>
          <Menu.Separator />
          <Menu.Group>
            <Menu.GroupLabel>{language.t("desktop.extensions")}</Menu.GroupLabel>
            <For each={props.model.choices().filter((item) => item.kind === "panel")}>
              {(choice) => (
                <Menu.CheckboxItem
                  checked={props.selected() === choice.key}
                  disabled={!choice.enabled}
                  onSelect={() => props.onChoose(choice.key)}
                >
                  <Icon name={choice.icon} />
                  <span class="truncate">{choice.title}</span>
                </Menu.CheckboxItem>
              )}
            </For>
          </Menu.Group>
        </Show>
      </MenuScroll>
    </Menu.Content>
  )
}

/** The side region's first step: a tool to show, listed in the body before anything else. */
export function WorkspaceChooser(props: { model: Workspace }) {
  const language = useLanguage()
  let first: HTMLButtonElement | undefined

  onMount(() => first?.focus({ preventScroll: true }))

  return (
    <Show when={props.model} keyed>
      {(model) => (
        <Show when={model.choosing()}>
          <section class="workspace-chooser" aria-label={language.t("workspace.chooseTool")} data-scrollable>
            <div class="workspace-chooser-inner">
              <p class="workspace-chooser-label">{language.t("workspace.chooseTool")}</p>
              <For each={model.choices().filter((item) => item.kind === "tool")}>
                {(choice, index) => (
                  <button
                    ref={(element) => {
                      if (index() === 0) first = element
                    }}
                    type="button"
                    disabled={!choice.enabled}
                    onClick={() => model.choose(choice.key)}
                  >
                    <Icon name={choice.icon} />
                    <span class="truncate">{choice.title}</span>
                  </button>
                )}
              </For>
              <div class="workspace-chooser-rule" />
              <button
                type="button"
                class="workspace-chooser-ext"
                aria-expanded={model.extOpen()}
                onClick={model.toggleExt}
              >
                <Icon name="grid-plus" />
                <span class="flex-1 truncate">{language.t("desktop.extensions")}</span>
                <Icon name={model.extOpen() ? "chevron-down" : "chevron-right"} />
              </button>
              <Show when={model.extOpen()}>
                <Show
                  when={model.choices().some((item) => item.kind === "panel")}
                  fallback={<p class="workspace-chooser-empty">{language.t("desktop.extensions.empty")}</p>}
                >
                  <For each={model.choices().filter((item) => item.kind === "panel")}>
                    {(choice) => (
                      <button
                        type="button"
                        class="workspace-chooser-ext-child"
                        disabled={!choice.enabled}
                        onClick={() => model.choose(choice.key)}
                      >
                        <Icon name={choice.icon} />
                        <span class="truncate">{choice.title}</span>
                      </button>
                    )}
                  </For>
                </Show>
              </Show>
            </div>
          </section>
        </Show>
      )}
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
              <div class="flex h-full min-h-0 flex-col">
                <div class="shrink-0">
                  <WorkspaceToolbar model={model} />
                </div>
                <div class="relative min-h-0 flex-1 overflow-hidden">
                  {model.pages.render(key, () => model.closePage(key))}
                </div>
              </div>
            </div>
          )}
        </For>
      )}
    </Show>
  )
}
