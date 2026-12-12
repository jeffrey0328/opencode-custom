import type { Accessor } from "solid-js"
import type { OpenOptions, PanelState } from "@opencode/plugin/gui"
import {
  appendSessionTab,
  closeSessionTab,
  openSessionTab,
  placeSessionTabs,
  previewSessionTab,
  type SessionPaneTarget,
  type SessionTabState,
} from "@/shell/state/session-tabs"

/** A scroll offset, as `Layout.scroll` stores it. */
export type ScrollOffset = { readonly x: number; readonly y: number }

/**
 * The side strip of one draft tab, and whether its region is open. It lives in that tab's memory only: nothing of it
 * is stored, and it starts over when the app reloads.
 */
export type DraftStripState = {
  opened: boolean
  tabs: SessionTabState
  /** The strip's own tabs the user closed. They stay closed until the region opens again after it emptied. */
  dismissed: readonly string[]
  scroll: Readonly<Record<string, ScrollOffset>>
  /** Where the strip's "+" asked its next tab to open, consumed by the next write as the session's intent is. */
  target?: SessionPaneTarget
}

/** The stored part of a draft strip that can continue in a session. */
export type DraftStripCarry = {
  readonly opened: boolean
  readonly tabs: SessionTabState
  readonly scroll: Readonly<Record<string, ScrollOffset>>
}

/** Keeps only tabs the user opened; listed defaults and the New tab view are not stored in the draft strip. */
export function draftStripCarry(state: DraftStripState): DraftStripCarry {
  return {
    opened: state.opened,
    tabs: {
      ...state.tabs,
      tabs: {
        ...state.tabs.tabs,
        all: [...state.tabs.tabs.all],
        panes: state.tabs.tabs.panes ? { ...state.tabs.tabs.panes } : undefined,
        selected: state.tabs.tabs.selected ? { ...state.tabs.tabs.selected } : undefined,
      },
    },
    scroll: { ...state.scroll },
  }
}

export const createDraftStripState = (): DraftStripState => ({
  opened: false,
  tabs: { tabs: { all: [] } },
  dismissed: [],
  scroll: {},
})

/** What a transition reads about the draft's panels when it runs. */
export type DraftStripPanels = {
  /** The keys that take the place of the strip's preview slot, as a file browser's launcher does. */
  transient(): ReadonlySet<string>
  /** The tabs the draft's panels list while the strip stores nothing of theirs. */
  defaults(): readonly string[]
}

/** Opens a tab where `Layout.open` places it, and shows the region. The strip's pending pane target lands it. */
export function openDraftTab(
  state: DraftStripState,
  key: string,
  options: OpenOptions | undefined,
  panels: DraftStripPanels,
): DraftStripState {
  const current = state.tabs
  const placement = options?.tab ?? "open"

  // An append adds the tab without showing it; a select also shows it.
  if (placement === "append" || placement === "select") {
    const appended = appendSessionTab(current.tabs, key)
    const next = placement === "select" ? { ...appended, active: key } : appended

    return {
      ...state,
      opened: true,
      target: undefined,
      tabs: { tabs: placeSessionTabs(current.tabs, next, state.target) },
    }
  }

  // An open takes the preview's place.
  const opened =
    placement === "preview"
      ? previewSessionTab(current, key, panels.transient())
      : openSessionTab(current, key, panels.transient())

  return {
    ...state,
    opened: true,
    target: undefined,
    tabs: { ...opened, tabs: placeSessionTabs(current.tabs, opened.tabs, state.target) },
  }
}

/**
 * Closes a tab; its neighbour is shown next. A tab the strip starts with stays closed, while one that took its place,
 * as an opened file takes the file browser's, brings it back. Closing the last tab closes the region.
 */
export function closeDraftTab(
  state: DraftStripState,
  key: string,
  panels: Pick<DraftStripPanels, "defaults">,
): DraftStripState {
  const defaults = panels.defaults()
  const dismissed = defaults.includes(key) ? [...state.dismissed, key] : state.dismissed
  const closed = closeSessionTab(state.tabs, key)
  const kept = closed.tabs.all
  // A tab the strip starts with comes back when nothing dismissed it and the strip no longer holds it.
  const restored = defaults.filter((tab) => !dismissed.includes(tab) && !kept.includes(tab))
  const all = [...kept, ...restored]

  // An emptied region opens again with every tab its panels list.
  if (all.length === 0) return { ...createDraftStripState(), scroll: state.scroll }

  return {
    ...state,
    tabs: { ...closed, tabs: placeSessionTabs(state.tabs.tabs, { ...closed.tabs, all }) },
    dismissed,
  }
}

/** Opens or closes the region. An emptied one opens with every tab its panels list. */
export function toggleDraftRegion(state: DraftStripState, panels: Pick<DraftStripPanels, "defaults">): DraftStripState {
  if (state.opened) return { ...state, opened: false }

  if (state.tabs.tabs.all.length > 0) return { ...state, opened: true }

  const all = [...panels.defaults()]

  return { ...state, opened: true, dismissed: [], tabs: { tabs: { all, active: all[0] } } }
}

/** Where a tab stands, as `Layout.state` reports it. */
export function draftTabState(state: DraftStripState, key: string): PanelState {
  if (!state.tabs.tabs.all.includes(key)) return "closed"

  if (state.tabs.tabs.active !== key) return "open"

  return state.opened ? "visible" : "active"
}

/**
 * A draft's strip as the layout API acts on it. The draft screen registers it while its draft is routed, and a
 * `Layout` call that names the draft context reaches it by `key`.
 */
export type DraftLayout = {
  /** The draft context's `key`. */
  readonly key: string
  opened(): boolean
  /** Opens or closes the region. */
  toggle(): void
  /** Closes the region without closing a tab. */
  hide(): void
  open(key: string, options?: OpenOptions): void
  close(key: string): void
  state(key: string): PanelState
  /** The keys stored in the strip that start with `${plugin}:`, without that prefix. */
  stored(plugin: string): readonly string[]
  scroll: {
    get(key: string): ScrollOffset | undefined
    set(key: string, value: ScrollOffset): void
  }
}

export function createDraftLayout(input: {
  key: string
  state: Accessor<DraftStripState>
  set(next: DraftStripState): void
  panels: DraftStripPanels
}): DraftLayout {
  const prefix = (plugin: string) => `${plugin}:`

  return {
    key: input.key,
    opened: () => input.state().opened,
    toggle: () => input.set(toggleDraftRegion(input.state(), input.panels)),
    hide: () => input.set({ ...input.state(), opened: false }),
    open: (key, options) => input.set(openDraftTab(input.state(), key, options, input.panels)),
    close: (key) => input.set(closeDraftTab(input.state(), key, input.panels)),
    state: (key) => draftTabState(input.state(), key),
    stored: (plugin) =>
      input
        .state()
        .tabs.tabs.all.flatMap((key) => (key.startsWith(prefix(plugin)) ? [key.slice(prefix(plugin).length)] : [])),
    scroll: {
      get: (key) => input.state().scroll[key],
      set: (key, value) => input.set({ ...input.state(), scroll: { ...input.state().scroll, [key]: value } }),
    },
  }
}
