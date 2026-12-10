import { createMemo, For, Show } from "solid-js"
import { syncSpinPhase } from "@opencode/ui/hooks"
import { Icon } from "@opencode/ui/icon"
import { IconButton } from "@opencode/ui/icon-button"
import { Loader } from "@opencode/ui/loader"
import { TitlebarItem } from "@opencode/plugin/gui"
import { useCurrentRoute } from "@/shell/state/layout"
import { useTabs } from "@/shell/tabs/tabs"
import { createPluginPages } from "./pages"
import { usePluginHost } from "./host"
import "./titlebar-items.css"

// What a pill shows and does: a `page` item is pressed while its page is open and opens or returns from it.
type Pill = { readonly item: TitlebarItem; readonly pressed?: boolean; readonly run?: () => void }

/** TitlebarItem contributions shown in the titlebar; one with `sessionOnly` shows only while a conversation is routed. */
export function useTitlebarItems() {
  const host = usePluginHost()
  const route = useCurrentRoute()
  const tabs = useTabs()
  const pages = createPluginPages()

  const pills = createMemo(() => {
    const current = route()
    const conversation = current.type === "session"

    return host.items(TitlebarItem).flatMap(({ plugin, value }): Pill[] => {
      if (!conversation && value.sessionOnly) return []

      if (value.page === undefined) return [{ item: value, pressed: value.pressed, run: () => value.run?.() }]

      // Resolved against the item's own plugin: another plugin's page with the same id is not this one.
      const page = value.page
      const open = current.type === "page" && current.plugin === plugin && current.page === page

      return [
        {
          item: value,
          pressed: open,
          run: pages.find(plugin, page) ? () => tabs.togglePage({ plugin, page }) : undefined,
        },
      ]
    })
  })

  // Keyed by id so a pill keeps its element (and hover state) while its item changes.
  const ids = createMemo(() => pills().map((pill) => pill.item.id), undefined, {
    equals: (a, b) => a.length === b.length && a.every((id, index) => id === b[index]),
  })

  return {
    ids,
    pill: (id: string) => pills().find((pill) => pill.item.id === id),
  }
}

export function TitlebarItems(props: { items: ReturnType<typeof useTitlebarItems>; vertical?: boolean }) {
  return (
    <For each={props.items.ids()}>
      {(id) => (
        <Show when={props.items.pill(id)}>
          {(pill) => <TitlebarItemButton pill={pill()} vertical={props.vertical} />}
        </Show>
      )}
    </For>
  )
}

/** The same items as icon buttons in the conversation rail, where a pill's label would not fit. */
export function RailItems(props: { items: ReturnType<typeof useTitlebarItems> }) {
  return (
    <For each={props.items.ids()}>
      {(id) => <Show when={props.items.pill(id)}>{(pill) => <RailItemButton pill={pill()} />}</Show>}
    </For>
  )
}

function RailItemButton(props: { pill: Pill }) {
  const label = () => props.pill.item.title ?? props.pill.item.label

  return (
    <IconButton
      type="button"
      variant="ghost-muted"
      size="large"
      state={props.pill.pressed ? "pressed" : undefined}
      aria-pressed={props.pill.pressed}
      aria-busy={!!props.pill.item.busy}
      disabled={!!props.pill.item.busy}
      aria-label={label()}
      title={label()}
      icon={
        <Show when={!props.pill.item.busy} fallback={<Loader />}>
          <Show when={props.pill.item.icon} fallback={<DownloadGlyph />}>
            {(icon) => <Icon name={icon()} />}
          </Show>
        </Show>
      }
      onClick={() => props.pill.run?.()}
    />
  )
}

function DownloadGlyph() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <path d="M7 11V3M3.5 7.63128L7 11L10.5 7.63128" stroke="currentColor" />
    </svg>
  )
}

function TitlebarItemButton(props: { pill: Pill; vertical?: boolean }) {
  const label = () => (
    <span
      data-slot="titlebar-update-label"
      class="shrink-0 whitespace-nowrap text-[11px] leading-4 text-v2-text-text-accent [font-weight:530] opacity-0 motion-safe:transition-all duration-150 ease-out group-hover:opacity-100 group-hover:translate-x-0 group-focus-within:opacity-100 group-focus-within:translate-x-0 motion-reduce:translate-x-0"
      classList={{
        "ms-px me-4 -translate-x-2 rtl:translate-x-2": props.vertical,
        "ms-2 me-px translate-x-2 rtl:-translate-x-2": !props.vertical,
      }}
    >
      {props.pill.item.label}
    </span>
  )

  // The pill grows to fit its label, so translated labels of any length show in full.
  return (
    <div
      data-slot="titlebar-update"
      class="group relative shrink-0 rounded-full bg-v2-background-bg-deep transition-[width] duration-150 ease-out [interpolate-size:allow-keywords] hover:z-30 hover:w-fit focus-within:z-30 focus-within:w-fit motion-reduce:transition-none"
      classList={{
        "h-7 w-7 self-start": props.vertical,
        "me-3 h-5 w-5": !props.vertical,
      }}
    >
      <button
        type="button"
        class="relative z-10 flex h-full w-full items-center overflow-hidden rounded-full text-v2-icon-icon-accent transition-[background-color] duration-150 ease-out focus-visible:-outline-offset-2 disabled:opacity-60 motion-reduce:transition-none [app-region:no-drag]"
        classList={{ "justify-start": props.vertical, "justify-end": !props.vertical }}
        onClick={() => props.pill.run?.()}
        disabled={!!props.pill.item.busy}
        aria-busy={!!props.pill.item.busy}
        aria-label={props.pill.item.title ?? props.pill.item.label}
        aria-pressed={props.pill.pressed}
      >
        <Show when={!props.vertical}>{label()}</Show>
        <span
          class="flex shrink-0 items-center justify-center"
          classList={{ "size-7": props.vertical, "size-5": !props.vertical }}
        >
          <Show
            when={!props.pill.item.busy}
            fallback={<span ref={syncSpinPhase} data-slot="titlebar-update-loader" aria-hidden="true" />}
          >
            <Show when={props.pill.item.icon} fallback={<DownloadGlyph />}>
              {(icon) => <Icon name={icon()} />}
            </Show>
          </Show>
        </span>
        <Show when={props.vertical}>{label()}</Show>
      </button>
    </div>
  )
}
