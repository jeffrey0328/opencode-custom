import { createFileTreeIconResolver, getBuiltInSpriteSheet } from "@pierre/trees"
import { createMemo, createSignal, For, Show } from "solid-js"
import { createVirtualizer, defaultRangeExtractor } from "@tanstack/solid-virtual"
import { getDirectory, getFilename } from "@opencode/util/path"
import { Icon } from "@opencode/ui/icon"
import type { ChangeKind } from "@opencode/plugin/gui/review"
import { createKeyed, usePlugin, type MountedSession, type SessionScreen } from "@opencode/plugin/gui"
import { OpenInAppContextMenuV2, useOpenInApp } from "./open-in-app"
import { resolveOpenInAppPath } from "./path"
import { FILE_TREE_ROW_HEIGHT, kindChange, normalizeFileTreeV2Path } from "./tree-model"

const kindLabel = (kind: ChangeKind) => {
  if (kind === "add") return "A"

  if (kind === "del") return "D"

  return "M"
}

function virtualScrollElement(root: HTMLElement | undefined) {
  return root?.isConnected ? root.closest<HTMLDivElement>("[data-scrollable]") : null
}

// Drives the highlight/selection of the flat search-result list from the filter
// input's keyboard events.
export function applyFileListKeyDown(
  event: KeyboardEvent,
  files: readonly string[],
  highlighted: string | undefined,
  options: { onHighlight: (path: string) => void; onSelect: (path: string) => void },
) {
  if (files.length === 0) return

  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    const currentIndex = highlighted ? files.indexOf(highlighted) : -1
    const delta = event.key === "ArrowDown" ? 1 : -1
    const start = currentIndex === -1 ? (delta > 0 ? 0 : files.length - 1) : currentIndex + delta
    const index = Math.max(0, Math.min(files.length - 1, start))
    options.onHighlight(files[index]!)
    event.preventDefault()

    return
  }

  if (event.key !== "Enter") return
  const target = highlighted ?? files[0]

  if (!target) return
  options.onSelect(target)
  event.preventDefault()
}

// Flat list for filtered search results: reuses data-component and row data-slots
// so file-tree.css styles its rows and sticky change badges.
export default function SessionFileList(props: {
  session: MountedSession
  screen: SessionScreen
  files: readonly string[]
  compact?: boolean
  active?: string
  highlighted?: string
  kinds?: ReadonlyMap<string, ChangeKind>
  id?: string
  role?: "listbox"
  optionID?: (path: string) => string
  onFileClick: (path: string) => void
  onFileDoubleClick?: (path: string) => void
}) {
  const ctx = usePlugin()

  const openIn = ctx.desktop ? useOpenInApp({ session: props.session, path: () => props.screen.file.root }) : undefined

  const active = () => normalizeFileTreeV2Path(props.active ?? "")
  const highlighted = () => normalizeFileTreeV2Path(props.highlighted ?? "")
  const normalized = createMemo(() => props.files.map(normalizeFileTreeV2Path))

  const disambiguation = createMemo(() => {
    if (!props.compact) return new Map<string, string>()
    const paths = normalized()
    const groups = new Map<string, string[]>()

    paths.forEach((path) => {
      const name = getFilename(path)
      const group = groups.get(name)

      if (group) group.push(path)
      else groups.set(name, [path])
    })
    const result = new Map<string, string>()

    groups.forEach((group) => {
      if (group.length < 2) return

      const suffixes = new Map<string, number>()

      group.forEach((path) => {
        const parts = getDirectory(path).split("/").filter(Boolean)
        let suffix = ""

        parts.toReversed().forEach((part) => {
          suffix = suffix ? `${part}/${suffix}` : part
          suffixes.set(suffix, (suffixes.get(suffix) ?? 0) + 1)
        })
      })
      group.forEach((path) => {
        const parts = getDirectory(path).split("/").filter(Boolean)
        let suffix = ""

        for (const part of parts.toReversed()) {
          suffix = suffix ? `${part}/${suffix}` : part

          if (suffixes.get(suffix) === 1) break
        }

        result.set(path, suffix || "/")
      })
    })

    return result
  })

  const [root, setRoot] = createSignal<HTMLDivElement>()
  const [focused, setFocused] = createSignal<string>()
  const iconResolver = createFileTreeIconResolver("complete")
  const spriteSheet = getBuiltInSpriteSheet("complete") ?? ""

  const virtualizer = createVirtualizer<HTMLDivElement, HTMLDivElement>({
    get count() {
      return props.files.length
    },
    getScrollElement: () => virtualScrollElement(root()),
    initialRect: { width: 0, height: 600 },
    get estimateSize() {
      const directories = disambiguation()
      const files = normalized()

      return (index: number) => (directories.has(files[index] ?? "") ? 44 : FILE_TREE_ROW_HEIGHT)
    },
    gap: 2,
    overscan: 10,
    get getItemKey() {
      const files = props.files

      return (index: number) => files[index] ?? index
    },
    rangeExtractor: (range) => {
      const indexes = defaultRangeExtractor(range)
      const path = focused()
      const index = path ? props.files.indexOf(path) : -1

      if (index < 0 || indexes.includes(index)) return indexes

      return [...indexes, index].sort((a, b) => a - b)
    },
  })

  // Keeps the highlighted result in the virtualized viewport.
  createKeyed(
    () => {
      const index = normalized().indexOf(highlighted())

      return index < 0 ? undefined : { index }
    },
    (target) =>
      queueMicrotask(() => {
        const range = virtualizer.range

        if (range && target.index >= range.startIndex && target.index <= range.endIndex) return

        virtualizer.scrollToIndex(target.index, { align: "auto" })
      }),
  )

  const virtualItemByKey = createMemo(
    () => new Map(virtualizer.getVirtualItems().map((item) => [item.key, item] as const)),
  )

  const virtualRowKeys = createMemo(() => virtualizer.getVirtualItems().map((item) => item.key))

  const resolveContextPath = (event: MouseEvent) => {
    for (const target of event.composedPath()) {
      if (target instanceof HTMLElement && target.dataset.slot === "file-tree-v2-row" && target.dataset.path) {
        return resolveOpenInAppPath(props.screen.file.root, target.dataset.path)
      }
    }
  }

  return (
    <OpenInAppContextMenuV2 state={openIn} resolvePath={resolveContextPath}>
      <div
        ref={setRoot}
        id={props.id}
        role={props.role}
        data-component="file-tree-v2"
        data-total-rows={props.files.length}
        style={{ position: "relative", height: `${virtualizer.getTotalSize()}px` }}
      >
        <div aria-hidden="true" class="hidden" innerHTML={spriteSheet} />
        <For each={virtualRowKeys()}>
          {(key) => {
            const path = String(key)
            const value = normalizeFileTreeV2Path(path)
            const icon = () => iconResolver.resolveIcon("file-tree-icon-file", value)
            const selected = () => (highlighted() ? highlighted() === value : active() === value)
            const highlightedRow = () => highlighted() === value
            const kind = () => props.kinds?.get(value)
            const directory = () => (value.includes("/") ? getDirectory(value) : undefined)
            const filename = () => getFilename(value)

            return (
              <Show when={virtualItemByKey().get(key)}>
                {(item) => (
                  <div
                    style={{
                      position: "absolute",
                      top: "0",
                      "inset-inline-start": "0",
                      width: "100%",
                      "min-width": props.compact ? "0" : "max-content",
                      height: `${item().size}px`,
                      transform: `translateY(${item().start}px)`,
                    }}
                  >
                    <button
                      type="button"
                      id={props.optionID?.(path)}
                      role={props.role ? "option" : undefined}
                      aria-selected={props.role ? selected() : undefined}
                      aria-expanded={props.compact && path.endsWith("/") ? !!props.screen.file.tree.state(value)?.expanded : undefined}
                      data-slot="file-tree-v2-row"
                      data-path={path}
                      data-selected={selected() ? "" : undefined}
                      data-highlighted={highlightedRow() ? "" : undefined}
                      data-compact-duplicate={props.compact && disambiguation().has(value) ? "" : undefined}
                      title={props.compact ? path : undefined}
                      aria-label={props.compact ? path : undefined}
                      style="padding-inline-start: 8px"
                      onFocus={() => setFocused(path)}
                      onBlur={() => setFocused(undefined)}
                      onClick={() => props.onFileClick(path)}
                      onDblClick={() => props.onFileDoubleClick?.(path)}
                    >
                      <Show when={!props.compact}>
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 16 16"
                          width="16"
                          height="16"
                          data-icon-name={icon().remappedFrom ?? icon().name}
                          data-icon-token={icon().token}
                          class="size-4 shrink-0"
                        >
                          <use href={`#${icon().name}`} />
                        </svg>
                      </Show>
                      <Show when={props.compact && path.endsWith("/")}>
                        <Icon
                          name={props.screen.file.tree.state(value)?.expanded ? "chevron-down" : "chevron-right"}
                          size="small"
                          class="shrink-0 rtl:scale-x-[-1]"
                        />
                      </Show>
                      <span data-slot="file-tree-v2-label" class="flex flex-1 shrink-0 items-center whitespace-nowrap">
                        <Show when={!props.compact && directory()}>
                          {(value) => <span class="text-12-medium text-text-muted shrink-0">{value()}</span>}
                        </Show>
                        <span data-slot="file-list-name" class="text-12-medium text-text-base shrink-0">
                          {filename()}
                          {props.compact && path.endsWith("/") ? "/" : ""}
                        </span>
                        <Show when={props.compact && disambiguation().get(value)}>
                          {(value) => (
                            <span data-slot="file-list-directory" class="text-12-medium text-text-muted">
                              {value()}
                            </span>
                          )}
                        </Show>
                      </span>
                      <Show when={kind()} fallback={<span data-slot="file-tree-v2-end" />}>
                        {(value) => (
                          <span data-slot="file-tree-v2-change" data-change={kindChange(value())}>
                            {kindLabel(value())}
                          </span>
                        )}
                      </Show>
                    </button>
                  </div>
                )}
              </Show>
            )
          }}
        </For>
      </div>
    </OpenInAppContextMenuV2>
  )
}
