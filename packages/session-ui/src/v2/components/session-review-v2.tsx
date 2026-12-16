import { useI18n } from "@opencode/ui/context/i18n"
import { SegmentedControlItem, SegmentedControl } from "@opencode/ui/segmented-control"
import { TextInput } from "@opencode/ui/text-input"
import { Keybind } from "@opencode/ui/keybind"
import { Icon } from "@opencode/ui/icon"
import { IconButton } from "@opencode/ui/icon-button"
import { Tooltip } from "@opencode/ui/tooltip"
import { Menu } from "@opencode/ui/menu"
import { LineCommentOverflowIcon } from "@opencode/ui/line-comment"
import type { SessionReviewDiffStyle } from "../../components/session-review"
import { ResizeHandle } from "@opencode/ui/resize-handle"
import { useLocale } from "@kobalte/core/i18n"
import { makeEventListener } from "@solid-primitives/event-listener"
import { createResizeObserver } from "@solid-primitives/resize-observer"
import { prefersReducedMotion } from "@opencode/ui/motion"
import { Show, createContext, createEffect, createMemo, createSignal, on, onCleanup, onMount, untrack, type JSX } from "solid-js"
import { getWorkerPool } from "../../pierre/worker"
import {
  SIDEBAR_EXIT_TIMEOUT_MS,
  createSidebarPresenceState,
  selectSidebarMounted,
  transitionSidebarPresence,
  type SidebarPresenceEvent,
} from "./sidebar-presence-machine"
import {
  SessionFilePanelV2,
  SessionFilePanelV2Empty,
  type SessionFilePanelV2SidebarSide,
} from "./session-file-panel-v2"

export const SESSION_REVIEW_V2_SIDEBAR_WIDTH_DEFAULT = 240

export const SESSION_REVIEW_V2_SIDEBAR_WIDTH_MIN = 200

export const SESSION_REVIEW_V2_SIDEBAR_WIDTH_MAX = 480

export type SessionReviewExpandMode = "expand" | "collapse"

export const SessionReviewV2HeaderContext = createContext<{ actions: () => JSX.Element }>()

export type SessionReviewV2Props = {
  compact?: boolean
  title?: JSX.Element
  stats?: JSX.Element
  empty?: JSX.Element
  sidebarOpen?: boolean
  sidebar?: JSX.Element
  sidebarToggle?: JSX.Element
  /** Defaults to `start`. */
  sidebarSide?: SessionFilePanelV2SidebarSide
  onSidebarSideChange?: (side: SessionFilePanelV2SidebarSide) => void
  activeFile?: string
  files: string[]
  onSelectFile: (file: string) => void
  diffStyle: SessionReviewDiffStyle
  toolbarAction?: JSX.Element
  onDiffStyleChange?: (style: SessionReviewDiffStyle) => void
  expandMode: SessionReviewExpandMode
  onExpandModeChange: (mode: SessionReviewExpandMode) => void
  preview?: JSX.Element
  hasDiffs: boolean
  previewRef?: (element: HTMLDivElement) => void
}

export type SessionReviewV2SidebarProps = {
  open: boolean
  transition: boolean
  /** The edge of the panel the sidebar sits on, which its resize handle faces away from. Defaults to `start`. */
  side?: SessionFilePanelV2SidebarSide
  title?: JSX.Element
  stats?: JSX.Element
  /** Controls at the header's end, after the stats. */
  actions?: JSX.Element
  filter: string
  onFilterChange: (value: string) => void
  onFilterKeyDown?: JSX.EventHandlerUnion<HTMLInputElement, KeyboardEvent>
  filterAutofocus?: boolean
  filterRef?: (element: HTMLInputElement) => void
  filterControls?: string
  filterActiveDescendant?: string
  filterExpanded?: boolean
  width?: number
  onWidthChange?: (width: number) => void
  minWidth?: number
  maxWidth?: number
  adaptive?: {
    defaultWidth: (available: number) => number
    onReset: () => void
  }
  viewportRef?: (element: HTMLDivElement) => void
  children?: JSX.Element
}

export function SessionReviewV2Sidebar(props: SessionReviewV2SidebarProps) {
  const i18n = useI18n()
  const [resizing, setResizing] = createSignal(false)
  const [available, setAvailable] = createSignal(0)
  const [draft, setDraft] = createSignal<number>()
  let root: HTMLDivElement | undefined

  onMount(() => {
    const parent = root?.closest<HTMLElement>('[data-slot="session-review-v2-body"]')

    if (!parent) return

    setAvailable(parent.clientWidth)
    createResizeObserver(parent, (rect) => setAvailable(rect.width))
  })

  const maxWidth = () =>
    props.adaptive && available()
      ? Math.max(0, available() - Math.min(240, available() / 2))
      : (props.maxWidth ?? SESSION_REVIEW_V2_SIDEBAR_WIDTH_MAX)

  const minWidth = () =>
    props.adaptive ? Math.min(96, maxWidth()) : (props.minWidth ?? SESSION_REVIEW_V2_SIDEBAR_WIDTH_MIN)

  const defaultWidth = () =>
    props.adaptive ? props.adaptive.defaultWidth(available()) : SESSION_REVIEW_V2_SIDEBAR_WIDTH_DEFAULT

  const width = () => {
    const value = props.adaptive ? (draft() ?? props.width ?? defaultWidth()) : (props.width ?? defaultWidth())

    return props.adaptive ? Math.max(minWidth(), Math.min(value, maxWidth())) : value
  }

  const resize = (next: number) => {
    if (!props.adaptive) return props.onWidthChange?.(next)

    if (resizing()) return setDraft(next)
    props.onWidthChange?.(next)
  }

  const reset = () => {
    if (!props.adaptive) return props.onWidthChange?.(SESSION_REVIEW_V2_SIDEBAR_WIDTH_DEFAULT)

    setDraft(undefined)
    props.adaptive.onReset()
  }

  const [presence, setPresence] = createSignal(createSidebarPresenceState(untrack(() => props.open)))
  let exitTimer: ReturnType<typeof setTimeout> | undefined

  const dispatch = (event: SidebarPresenceEvent) => {
    const next = transitionSidebarPresence(untrack(presence), event)

    setPresence(next.state)
    next.effects.forEach((effect) => {
      clearTimeout(exitTimer)
      exitTimer = setTimeout(
        () => dispatch({ type: "exit.timed-out", attempt: effect.attempt }),
        SIDEBAR_EXIT_TIMEOUT_MS,
      )
    })
  }

  createEffect(
    on(
      () => props.open,
      (open) =>
        dispatch({ type: "open.changed", open, animate: untrack(() => props.transition) && !prefersReducedMotion() }),
      { defer: true },
    ),
  )
  onCleanup(() => clearTimeout(exitTimer))

  const closing = () => presence().status === "closing"

  return (
    <div
      ref={root}
      data-component="session-review-v2-sidebar-root"
      data-adaptive={props.adaptive ? "" : undefined}
      style={props.adaptive ? { "--session-review-v2-sidebar-width": `${width()}px` } : undefined}
    >
      <Show when={selectSidebarMounted(presence())}>
        <aside
          data-slot="session-review-v2-sidebar"
          data-presence={presence().status}
          data-transition={props.transition ? "" : undefined}
          data-resizing={resizing() ? "" : undefined}
          aria-hidden={closing() || undefined}
          inert={closing() || undefined}
          style={{ "--session-review-v2-sidebar-width": `${width()}px` }}
          onTransitionEnd={(event) => {
            if (event.target === event.currentTarget && event.propertyName === "width") dispatch({ type: "exit.ended" })
          }}
        >
          <div data-slot="session-review-v2-sidebar-header">
            <div data-slot="session-review-v2-sidebar-title">{props.title}</div>
            {props.stats}
            {props.actions}
          </div>
          <div data-slot="session-review-v2-sidebar-filter">
            <TextInput
              type="search"
              value={props.filter}
              onInput={(event) => props.onFilterChange(event.currentTarget.value)}
              onKeyDown={props.onFilterKeyDown}
              autofocus={props.filterAutofocus}
              ref={props.filterRef}
              role={props.filterControls ? "combobox" : undefined}
              aria-autocomplete={props.filterControls ? "list" : undefined}
              aria-controls={props.filterControls}
              aria-activedescendant={props.filterActiveDescendant}
              aria-expanded={props.filterControls ? props.filterExpanded : undefined}
              showClearButton={props.filter.length > 0}
              clearLabel={i18n.t("ui.list.clearFilter")}
              onClearClick={() => props.onFilterChange("")}
              placeholder={i18n.t("ui.sessionReviewV2.filterFiles")}
              aria-label={i18n.t("ui.sessionReviewV2.filterFiles")}
              leadingIcon={
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 14 14"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                  aria-hidden="true"
                >
                  <path
                    d="M12.25 12.25L10.0625 10.0625M11.0833 6.41667C11.0833 8.994 8.994 11.0833 6.41667 11.0833C3.83934 11.0833 1.75 8.994 1.75 6.41667C1.75 3.83934 3.83934 1.75 6.41667 1.75C8.994 1.75 11.0833 3.83934 11.0833 6.41667Z"
                    stroke="currentColor"
                    stroke-linecap="square"
                  />
                </svg>
              }
            />
          </div>
          <div data-slot="session-review-v2-sidebar-tree" class="group/file-tree-v2">
            <div
              data-slot="session-review-v2-sidebar-viewport"
              data-scrollable
              ref={(element) => props.viewportRef?.(element)}
            >
              {props.children}
            </div>
          </div>
        </aside>
      </Show>
      <Show when={props.open && props.onWidthChange}>
        <div data-slot="session-review-v2-sidebar-resize">
          <ResizeHandle
            direction="horizontal"
            edge={props.side === "end" ? "start" : "end"}
            size={width()}
            min={minWidth()}
            max={maxWidth()}
            onResize={resize}
            onDraggingChange={(dragging) => {
              setResizing(dragging)

              if (dragging || !props.adaptive) return
              const value = draft()

              if (value !== undefined) props.onWidthChange?.(value)
              setDraft(undefined)
            }}
            role={props.adaptive ? "separator" : undefined}
            tabIndex={props.adaptive ? 0 : undefined}
            aria-label={props.adaptive ? i18n.t("ui.sessionReviewV2.resizeSidebar") : undefined}
            aria-orientation={props.adaptive ? "vertical" : undefined}
            aria-valuenow={props.adaptive ? Math.round(width()) : undefined}
            aria-valuemin={props.adaptive ? Math.round(minWidth()) : undefined}
            aria-valuemax={props.adaptive ? Math.round(maxWidth()) : undefined}
            onKeyDown={(event) => {
              if (!props.adaptive || !["ArrowLeft", "ArrowRight", "Home", "End", "Enter"].includes(event.key)) return
              event.preventDefault()

              if (event.key === "Enter") return reset()

              const rtl = getComputedStyle(event.currentTarget).direction === "rtl"
              const sign = (rtl ? -1 : 1) * (props.side === "end" ? -1 : 1)

              if (event.key === "Home") return resize(minWidth())

              if (event.key === "End") return resize(maxWidth())

              const next = width() + (event.key === "ArrowRight" ? 10 : -10) * sign

              resize(Math.max(minWidth(), Math.min(next, maxWidth())))
            }}
            onDblClick={reset}
          />
        </div>
      </Show>
    </div>
  )
}

export function SessionReviewV2(props: SessionReviewV2Props) {
  const i18n = useI18n()
  const locale = useLocale()
  let previousButton: HTMLButtonElement | undefined
  let nextButton: HTMLButtonElement | undefined
  let compactButton: HTMLButtonElement | undefined

  createEffect(() => {
    getWorkerPool()
  })

  const fileIndex = () => {
    const files = props.files

    if (files.length === 0) return -1

    const active = props.activeFile
    const i = active ? files.indexOf(active) : -1

    if (i >= 0) return i

    return 0
  }

  const prev = () => {
    if (!canCycle()) return

    return props.files[(fileIndex() - 1 + props.files.length) % props.files.length]
  }

  const next = () => {
    if (!canCycle()) return

    return props.files[(fileIndex() + 1) % props.files.length]
  }

  const canCycle = () => props.files.length > 0
  const previousKey = () => (locale.direction() === "rtl" ? "ArrowRight" : "ArrowLeft")
  const nextKey = () => (locale.direction() === "rtl" ? "ArrowLeft" : "ArrowRight")
  const showCollapsedMeta = () => props.sidebarOpen === false
  // Memoize slot getters so Show conditions do not instantiate throwaway elements.
  const title = createMemo(() => props.title)
  const stats = createMemo(() => props.stats)

  const cycle = (file: string | undefined) => {
    if (!file) return
    props.onSelectFile(file)
  }

  const cycleCompact = (file: string | undefined) => {
    if (!file || file === props.activeFile) return
    const previous = compactButton

    cycle(file)
    queueMicrotask(() => {
      const active = document.activeElement

      if (active !== document.body && active !== previous && !active?.closest('[role="menu"]')) return

      if (compactButton === previous || !compactButton?.isConnected) return
      compactButton.focus({ preventScroll: true })
    })
  }

  // Keep the advertised arrow keys working while the
  // pane is mounted, but never while typing in an input or comment editor.
  makeEventListener(document, "keydown", (event) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return

    if (event.key !== previousKey() && event.key !== nextKey()) return
    const target = event.target

    if (target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select"))) return

    if (props.compact && target instanceof HTMLElement && target.closest('[role="menu"]')) return

    if (!props.hasDiffs || !canCycle()) return
    const previous = event.key === previousKey()
    const file = previous ? prev() : next()

    if (!file) return
    const active = document.activeElement

    event.preventDefault()
    ;(props.compact && active === compactButton ? cycleCompact : cycle)(file)

    if (active !== previousButton && active !== nextButton) return
    ;(previous ? previousButton : nextButton)?.focus({ preventScroll: true })
  })

  const toolbarStart = () => (
    <>
      <Show when={showCollapsedMeta()}>
        <div data-slot="session-review-v2-toolbar-collapsed-meta">
          <Show when={title()}>
            <div data-slot="session-review-v2-toolbar-title">{title()}</div>
          </Show>
          {stats()}
          <Show when={canCycle()}>
            <span data-slot="session-review-v2-file-position">
              {fileIndex() + 1}/{props.files.length}
            </span>
          </Show>
        </div>
      </Show>
      <div class="flex items-center">
        <Tooltip
          openDelay={2000}
          inactive={!prev()}
          value={
            <>
              {i18n.t("ui.sessionReviewV2.previousFile")}
              <Keybind keys={[locale.direction() === "rtl" ? "→" : "←"]} variant="neutral" />
            </>
          }
        >
          <IconButton
            ref={previousButton}
            icon={<Icon name="arrow-left" />}
            variant="ghost"
            size="small"
            class="session-review-v2-file-nav-button"
            disabled={!prev()}
            onClick={() => cycle(prev())}
            aria-label={i18n.t("ui.sessionReviewV2.previousFile")}
          />
        </Tooltip>
        <Tooltip
          openDelay={2000}
          inactive={!next()}
          value={
            <>
              {i18n.t("ui.sessionReviewV2.nextFile")}
              <Keybind keys={[locale.direction() === "rtl" ? "←" : "→"]} variant="neutral" />
            </>
          }
        >
          <IconButton
            ref={nextButton}
            icon={<Icon name="arrow-right" />}
            variant="ghost"
            size="small"
            class="session-review-v2-file-nav-button"
            disabled={!next()}
            onClick={() => cycle(next())}
            aria-label={i18n.t("ui.sessionReviewV2.nextFile")}
          />
        </Tooltip>
      </div>
    </>
  )

  const toolbarEnd = () => (
    <>
      {props.toolbarAction}
      <SegmentedControl
        value={props.expandMode}
        onChange={(value) => {
          if (value !== "expand" && value !== "collapse") return
          props.onExpandModeChange(value)
        }}
        class="session-review-v2-segmented-control session-review-v2-segmented-control--icon"
        aria-label={i18n.t("ui.sessionReviewV2.expandMode")}
      >
        <Tooltip openDelay={2000} value={i18n.t("ui.sessionReviewV2.showAllLines")}>
          <SegmentedControlItem value="expand" aria-label={i18n.t("ui.sessionReviewV2.showAllLines")}>
            <Icon name="expand" />
          </SegmentedControlItem>
        </Tooltip>
        <Tooltip openDelay={2000} value={i18n.t("ui.sessionReviewV2.hideNonDiffLines")}>
          <SegmentedControlItem value="collapse" aria-label={i18n.t("ui.sessionReviewV2.hideNonDiffLines")}>
            <Icon name="collapse" />
          </SegmentedControlItem>
        </Tooltip>
      </SegmentedControl>
      <Show when={props.onDiffStyleChange}>
        <SegmentedControl
          value={props.diffStyle}
          onChange={(value) => {
            if (value !== "unified" && value !== "split") return
            props.onDiffStyleChange?.(value)
          }}
          class="session-review-v2-segmented-control session-review-v2-segmented-control--icon"
          aria-label={i18n.t("ui.sessionReviewV2.diffView")}
        >
          <Tooltip openDelay={2000} value={i18n.t("ui.sessionReviewV2.unifiedDiff")}>
            <SegmentedControlItem value="unified" aria-label={i18n.t("ui.sessionReviewV2.unifiedDiff")}>
              <Icon name="unified" />
            </SegmentedControlItem>
          </Tooltip>
          <Tooltip openDelay={2000} value={i18n.t("ui.sessionReviewV2.splitDiff")}>
            <SegmentedControlItem value="split" aria-label={i18n.t("ui.sessionReviewV2.splitDiff")}>
              <Icon name="split" />
            </SegmentedControlItem>
          </Tooltip>
        </SegmentedControl>
      </Show>
    </>
  )

  const compactActions = () => (
    <>
      {props.toolbarAction}
      <Menu gutter={4}>
        <Menu.Trigger
          as="button"
          ref={compactButton}
          type="button"
          data-slot="session-review-v2-compact-menu"
          aria-label={i18n.t("ui.message.moreActions")}
        >
          <LineCommentOverflowIcon />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content>
            <Menu.Item disabled={!prev()} onSelect={() => cycleCompact(prev())}>
              {i18n.t("ui.sessionReviewV2.previousFile")}
            </Menu.Item>
            <Menu.Item disabled={!next()} onSelect={() => cycleCompact(next())}>
              {i18n.t("ui.sessionReviewV2.nextFile")}
            </Menu.Item>
            <Menu.Item onSelect={() => props.onExpandModeChange(props.expandMode === "expand" ? "collapse" : "expand")}>
              {i18n.t(
                props.expandMode === "expand"
                  ? "ui.sessionReviewV2.hideNonDiffLines"
                  : "ui.sessionReviewV2.showAllLines",
              )}
            </Menu.Item>
            <Show when={props.onDiffStyleChange}>
              <Menu.Item
                onSelect={() => props.onDiffStyleChange?.(props.diffStyle === "unified" ? "split" : "unified")}
              >
                {i18n.t(
                  props.diffStyle === "unified" ? "ui.sessionReviewV2.splitDiff" : "ui.sessionReviewV2.unifiedDiff",
                )}
              </Menu.Item>
            </Show>
          </Menu.Content>
        </Menu.Portal>
      </Menu>
    </>
  )

  return (
    <SessionReviewV2HeaderContext.Provider value={props.compact ? { actions: compactActions } : undefined}>
      <SessionFilePanelV2
        sidebar={props.sidebar}
        sidebarToggle={props.sidebarToggle}
        sidebarCollapsed={props.sidebarOpen === false}
        sidebarSide={props.sidebarSide}
        previewRef={props.previewRef}
        onSidebarSideChange={props.onSidebarSideChange}
        toolbar={!props.compact && (props.hasDiffs || props.sidebarOpen === false)}
        toolbarStart={props.compact ? undefined : toolbarStart()}
        toolbarEnd={props.compact ? undefined : toolbarEnd()}
      >
        <Show when={props.hasDiffs} fallback={props.empty}>
          <Show when={props.activeFile} fallback={<SessionFilePanelV2Empty>{props.empty}</SessionFilePanelV2Empty>}>
            {props.preview}
          </Show>
        </Show>
      </SessionFilePanelV2>
    </SessionReviewV2HeaderContext.Provider>
  )
}

export function SessionReviewV2SidebarToggle(props: { opened: boolean; disabled?: boolean; onToggle: () => void }) {
  const i18n = useI18n()

  return (
    <Tooltip value={i18n.t("ui.sessionReviewV2.toggleSidebar")}>
      <IconButton
        variant="ghost"
        size="small"
        class="session-review-v2-sidebar-toggle"
        aria-label={i18n.t("ui.sessionReviewV2.toggleSidebar")}
        aria-expanded={props.opened}
        data-expanded={props.opened ? "" : undefined}
        disabled={props.disabled}
        onClick={props.onToggle}
        icon={<Icon name="filetree" />}
      />
    </Tooltip>
  )
}
