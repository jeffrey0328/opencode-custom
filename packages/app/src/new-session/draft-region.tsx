import {
  Show,
  createEffect,
  createMemo,
  createRenderEffect,
  createSignal,
  on,
  onCleanup,
  untrack,
  type Accessor,
} from "solid-js"
import { createMediaQuery } from "@solid-primitives/media"
import { createResizeObserver } from "@solid-primitives/resize-observer"
import type { MountedSession, SessionScreen } from "@opencode/plugin/gui"
import { BuiltinPanel } from "@opencode/plugin/gui/builtin"
import { SessionHeaderActions } from "@/session/header/session-header-actions"
import { useCommand } from "@/shell/commands/command"
import {
  createPanelMotion,
  guardClosingFocus,
  holdLandingWidth,
  panelOpacity,
  setPanelResizing,
} from "@/shell/panel-motion"
import { useLanguage } from "@/runtime/i18n/language"
import { useTabs } from "@/shell/tabs/tabs"
import { createClosedTabs } from "@/runtime/plugin/closed-tabs"
import {
  createDraftLayout,
  createDraftStripState,
  draftStripCarry,
  type DraftStripState,
} from "@/runtime/plugin/draft-strip"
import { usePluginHost } from "@/runtime/plugin/host"
import { usePluginAttachment } from "@/runtime/plugin/host-apis"
import { panelKey } from "@/runtime/plugin/panel-keys"
import { createPanelSidebar, createRegion } from "@/runtime/plugin/panels"
import { DraftPaneTabs } from "@/runtime/plugin/side-region"
import { createWorkspace, WorkspacePages, WorkspaceToolbar } from "@/runtime/plugin/workspace"
import { useConversations } from "@/shell/conversations"
import { WorkspaceResizeHandle } from "@/shell/workspace-resize-handle"
import type { SessionPane } from "@/shell/state/session-tabs"

/** The share of the row the region takes when it is open; the prompt keeps the rest. */
const REGION_SHARE = "44%"

/** Rewrites the strip's keys, the selected tab included, as a panel's `normalize` canonicalizes them. */
function remapStrip(state: DraftStripState, rewrite: (tab: string) => string) {
  const tabs = state.tabs.tabs
  const all = Array.from(new Set(tabs.all.map(rewrite)))
  const active = tabs.active === undefined ? undefined : rewrite(tabs.active)

  const changed =
    active !== tabs.active || all.length !== tabs.all.length || all.some((tab, index) => tab !== tabs.all[index])

  return changed ? { ...state, tabs: { ...state.tabs, tabs: { ...tabs, all, active } } } : state
}

/**
 * The side region of a draft: the panels that opt into drafts, in a strip that lives in the draft tab's memory. Its
 * open state, tabs and selection are never stored. With the `draft_side_region` flag on, the strip offers the
 * session's New tab view: launchers, the plugins' new-tab slots and recently closed tabs.
 */
export function createDraftRegion(input: {
  draftID: string
  view: Accessor<MountedSession>
  screen: SessionScreen
  hasProject?: Accessor<boolean>
}) {
  const tabs = useTabs()
  const host = usePluginHost()
  const attachment = usePluginAttachment()
  const language = useLanguage()
  const command = useCommand()
  const isDesktop = createMediaQuery("(min-width: 768px)")
  const conversations = useConversations()
  const hasProject = () => input.hasProject?.() ?? true
  // Read once at setup: promoting the draft replaces its tab before the route leaves, and the transfer below runs
  // after the tab is gone.
  const draftTab = tabs.draft(input.draftID)
  const from = input.view()

  const parity = createMemo(
    () => !!conversations || input.view().server.data.location.flag("draft_side_region", input.view().location),
  )

  const [strip, setStrip] = tabs.state(draftTab, "draft-side-region", () => {
    const state = createSignal(createDraftStripState())

    // The draft's tab memory goes when the draft is discarded or its promotion completes. The panels move their
    // draft-keyed state to the promoted session then, or clean it up; the host carries the strip's keys itself.
    onCleanup(() =>
      attachment.transferDraft(from, tabs.takePromotedDraftID(input.draftID), draftStripCarry(state[0]())),
    )

    return state
  })

  // What each panel lists while the strip stores nothing of its own. An emptied region opens with these again.
  const defaults = createMemo(() =>
    host
      .items(BuiltinPanel)
      .filter((item) => item.value.region === "side" && item.value.newSession === true)
      .flatMap((item) =>
        item.value
          .list({
            get session() {
              return input.view()
            },
            screen: input.screen,
            open: [],
          })
          .map((tab) => panelKey(item.plugin, tab.id)),
      ),
  )

  let presence: HTMLDivElement | undefined
  let content: HTMLDivElement | undefined

  const motion = createPanelMotion({
    open: () => isDesktop() && strip().opened,
    identity: () => from.key,
    paint: (closed) => {
      if (content) content.style.opacity = panelOpacity(closed)

      if (presence)
        presence.style.width =
          closed === 1 ? "0px" : `calc(${conversations ? "var(--draft-side-width)" : REGION_SHARE} * ${1 - closed})`
    },
    element: () => presence,
    distance: () => presence?.getBoundingClientRect().width,
  })

  const region = createRegion({
    region: "side",
    // Only a panel that opts into drafts lists and renders on one.
    only: (panel) => panel.newSession === true,
    view: input.view,
    screen: input.screen,
    tabs: () => ({
      tabs: () => strip().tabs.tabs,
      all: () => strip().tabs.tabs.all,
      active: () => strip().tabs.tabs.active,
      setAll: (all) =>
        setStrip((state) => {
          const preview = state.tabs.preview

          return {
            ...state,
            tabs: {
              tabs: { ...state.tabs.tabs, all },
              preview: preview && all.includes(preview) ? preview : undefined,
            },
          }
        }),
      setActive: (tab) =>
        tab && setStrip((state) => ({ ...state, tabs: { ...state.tabs, tabs: { ...state.tabs.tabs, active: tab } } })),
      close: (key) => layout.close(key),
      remap: (rewrite) => setStrip((state) => remapStrip(state, rewrite)),
      target: (pane, plugin, index) => setStrip((state) => ({ ...state, target: { pane, plugin, index } })),
    }),
    closed: createClosedTabs(),
    open: (key) => layout.open(key, { tab: "select" }),
    side: () => ({ opened: () => strip().opened, toggle: () => layout.toggle() }),
    // Closing the last tab closes the region, which opens with every panel's tab again.
    onEmptied: () => setStrip((state) => (state.opened ? { ...state, opened: false } : state)),
    settled: (run) => motion.whenSettled(run),
  })

  // A plugin's `Layout` call that names the draft context changes this strip, in place of the stored layout.
  const layout = createDraftLayout({
    key: from.key,
    state: strip,
    set: setStrip,
    panels: {
      transient: () =>
        new Set(
          region
            .entries()
            .filter((entry) => entry.tab.transient)
            .map((entry) => entry.key),
        ),
      defaults,
    },
  })

  onCleanup(attachment.draft(layout))

  // Register the draft before workspace tools can open a panel through Sessions.draft().
  createRenderEffect(() => {
    if (!parity() || (conversations && (!hasProject() || !conversations.workspace.key()))) return

    onCleanup(attachment.draftView(input.view()))
  })

  const workspace = createWorkspace({ region, view: input.view, opened: () => strip().opened, hasProject })

  createEffect(
    on(
      () => [conversations?.workspace.ready(), conversations?.workspace.key(), hasProject(), strip().opened] as const,
      ([ready, key, selected, opened], previous) => {
        if (!conversations || !ready) return

        if (!previous || !previous[0] || previous[1] !== key || previous[2] !== selected) {
          const desired = !!key && selected && (conversations.workspace.rightOpen() ?? false)

          if (opened !== desired) untrack(() => layout.toggle())

          return
        }

        if (!selected || !key) {
          if (opened) untrack(() => layout.hide())

          return
        }

        if (previous[3] !== opened) conversations.workspace.setRightOpen(opened)
      },
    ),
  )

  const toggle = () => {
    if (conversations && (!hasProject() || !conversations.workspace.key())) return

    if (workspace) return workspace.toggle()
    region.toggle()
  }

  // The session's shortcut opens the draft's region too, so its toggle shows the same keybind.
  command.register("new-session-review", () => [
    {
      id: "review.toggle",
      title: language.t("command.review.toggle"),
      category: language.t("command.category.view"),
      keybind: "mod+shift+r",
      onSelect: toggle,
    },
  ])

  const sideFocused = () => !!document.activeElement?.closest("#review-panel")

  // The side region's own tab shortcuts, as the session registers them, while the parity is on.
  command.register("new-session-side-tabs", () =>
    parity()
      ? [
          {
            id: "file.tab.new",
            title: "",
            hidden: true,
            keybind: "mod+t",
            when: sideFocused,
            onSelect: () => region.openNewTab("side"),
          },
          {
            id: "new-session-side-close",
            title: "",
            hidden: true,
            follows: "tab.close",
            when: sideFocused,
            onSelect: () => {
              if (region.closeNewTab("side")) return

              const key = region.pane("side").active()
              const tab = key ? region.entry(key)?.tab : undefined

              if (key && tab && !tab.pinned && tab.closable !== false) return region.close(key)
              region.toggle()
            },
          },
        ]
      : [],
  )

  return {
    region,
    workspace,
    conversations,
    toggle,
    view: input.view,
    screen: input.screen,
    key: from.key,
    opened: () => strip().opened,
    preview: () => strip().tabs.preview,
    parity,
    motion,
    presenceEl: () => presence,
    contentEl: () => content,
    setPresence: (el: HTMLDivElement) => (presence = el),
    setContent: (el: HTMLDivElement) => (content = el),
    /** Where the strip's "+" asks its next tab to open, as the session's pane-target intent. */
    setTarget: (pane: SessionPane, plugin?: string, index?: number) =>
      setStrip((state) => ({ ...state, target: { pane, plugin, index } })),
    /** Promotes the preview tab: opens and selects it, as the session's strip does. */
    promote: (key: string) => layout.open(key, { tab: "select" }),
  }
}

export type DraftRegion = ReturnType<typeof createDraftRegion>

/** The draft's review toggle, with the session toggle's icon, label and keybind. */
export function DraftReviewToggle(props: { opened: Accessor<boolean>; onToggle: () => void }) {
  const language = useLanguage()
  const command = useCommand()
  const conversations = useConversations()
  // The region shows on wide screens only, as the session's does.
  const isDesktop = createMediaQuery("(min-width: 768px)")

  return (
    <SessionHeaderActions
      state={{
        reviewLabel: language.t("command.review.toggle"),
        reviewKeybind: command.keybindParts("review.toggle"),
        reviewVisible: isDesktop(),
        get reviewOpened() {
          return props.opened()
        },
        onReviewToggle: props.onToggle,
        highlight: !!conversations,
      }}
    />
  )
}

/** The draft's side region beside its prompt, on the shared panel spring. */
export function DraftSideRegion(props: { region: DraftRegion }) {
  const language = useLanguage()
  const isDesktop = createMediaQuery("(min-width: 768px)")
  const sidebar = createPanelSidebar()
  const [root, setRoot] = createSignal<HTMLElement>()
  const [rowWidth, setRowWidth] = createSignal(0)
  const [sideWidth, setSideWidth] = createSignal(0)
  const shown = () => isDesktop() && props.region.opened()
  const motion = props.region.motion

  createResizeObserver(
    () => root()?.closest<HTMLElement>("[data-draft-row]"),
    ({ width }) => setRowWidth(width),
  )
  createResizeObserver(
    () => root(),
    ({ width }) => setSideWidth(width),
  )

  // The region's contents keep the width they land at, so a centred file tree does not jump half the change.
  holdLandingWidth(
    () => props.region.contentEl(),
    "blocks",
    () => props.region.contentEl()?.querySelector<HTMLElement>('[data-slot="session-review-content"]'),
  )

  // Focus leaves a region that is closing, back to the draft's review toggle.
  guardClosingFocus({
    root,
    closing: () => !shown() && motion.present(),
    target: () => document.querySelector<HTMLElement>('[data-slot="session-review-toggle"] button') ?? undefined,
  })

  createRenderEffect(() => props.region.region.syncSideOpen(shown() && motion.present()))

  return (
    <Show when={motion.mounted()}>
      <div
        ref={props.region.setPresence}
        data-slot="session-side-panel-presence"
        class={`${props.region.conversations ? "z-20" : "z-0"} min-w-0 h-full overflow-visible ${
          motion.present() ? "relative shrink-0" : "absolute inset-y-0 end-0 w-0 [content-visibility:hidden]"
        }`}
        style={{
          width: "0px",
          "--draft-side-width": props.region.workspace?.independent()
            ? "100%"
            : `min(${props.region.conversations?.workspace.right() ?? 404}px, max(304px, 100% - ${props.region.conversations ? 434 : 428}px))`,
        }}
      >
        <Show when={props.region.conversations && shown() && !props.region.workspace?.independent()}>
          <WorkspaceResizeHandle
            class="z-[100]"
            direction="horizontal"
            side="right"
            size={sideWidth() || props.region.conversations!.workspace.right()}
            min={304}
            max={Math.max(304, Math.min(556, rowWidth() ? rowWidth() - 434 : 556))}
            onResize={(width) => props.region.conversations!.workspace.setRight(width)}
            reset={() => props.region.conversations!.workspace.setRight(404)}
            onDraggingChange={setPanelResizing}
          />
        </Show>
        <div
          ref={props.region.setContent}
          data-slot="session-side-panel-content"
          class="absolute inset-y-0 start-0 size-full [contain:layout_style] will-change-[opacity]"
        >
          <div data-slot="session-side-region" class="absolute inset-0 min-h-0 overflow-visible">
            <div data-slot="session-side-region-presence" class="absolute inset-0">
              <aside
                ref={setRoot}
                id="review-panel"
                data-focus-scope
                tabIndex={-1}
                aria-label={language.t("session.panel.reviewAndFiles")}
                aria-hidden={!shown()}
                data-focused={props.region.region.focus.focused() || undefined}
                class="relative h-full w-full min-w-0 flex overflow-hidden bg-v2-background-bg-base rounded-[10px] shadow-[var(--v2-elevation-raised)] outline-none"
              >
                <div
                  data-slot="session-review-content"
                  class="h-full flex flex-col shrink-0 contain-strict"
                  style={{ width: "var(--panel-hold-width, 100%)" }}
                >
                  <div class="relative min-h-0 flex-1 flex flex-col">
                    <div
                      data-slot="session-side-pane"
                      data-pane="side"
                      class="relative min-h-0 min-w-0 bg-v2-background-bg-base flex-1"
                      classList={{
                        hidden: props.region.workspace?.pageVisible(),
                      }}
                      inert={props.region.workspace?.pageVisible() || undefined}
                    >
                      <DraftPaneTabs
                        workspace={props.region.workspace}
                        toolbar={
                          props.region.workspace ? (
                            <WorkspaceToolbar model={props.region.workspace} />
                          ) : undefined
                        }
                        pane={props.region.region.pane("side")}
                        region={props.region.region}
                        view={props.region.view()}
                        screen={props.region.screen}
                        preview={props.region.preview}
                        target={props.region.setTarget}
                        promote={props.region.promote}
                        sidebar={sidebar}
                        shown={() =>
                          shown() && motion.present() && !props.region.workspace?.pageVisible()
                        }
                        present={motion.present}
                        animate={() => false}
                        placeholder
                        fixed={!props.region.parity()}
                        actions={props.region.parity()}
                        toggle={
                          props.region.conversations ? undefined : (
                            <DraftReviewToggle opened={props.region.opened} onToggle={props.region.toggle} />
                          )
                        }
                      />
                    </div>
                    <WorkspacePages model={props.region.workspace} />
                  </div>
                </div>
              </aside>
            </div>
          </div>
        </div>
      </div>
    </Show>
  )
}
