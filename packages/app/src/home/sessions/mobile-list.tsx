import type { SessionInfo } from "@opencode/client/promise"
import type { Data } from "@opencode/client/solid"
import { For, Match, Show, Switch, createEffect, createMemo, createSignal, onCleanup } from "solid-js"
import { useQuery } from "@tanstack/solid-query"
import { looksLikeSessionID } from "@/session/search"
import { Icon } from "@opencode/ui/icon"
import { Loader } from "@opencode/ui/loader"
import { useLanguage } from "@/runtime/i18n/language"
import type { ServerConnection } from "@/runtime/server/registry"
import { useSessionTabAvatarState } from "@/shell/layout/project-avatar-state"
import { getRelativeTime } from "@/shell/time"
import { useSessionPendingCount } from "@/session/requests/pending"
import { sessionLabel } from "@/session/title"
import "@/shell/mobile-theme.css"
import { PendingBadge } from "@/shell/titlebar/mobile-header"
import type { HomeSessionsListView } from "./load-machine"
import { createPreviewLoader, lastMessageText } from "./preview"
import type { HomeSessionRecord } from "./records"

const skeletonRow = "mx-1 my-2.5 h-[52px] animate-pulse rounded-[14px] bg-[color:var(--phone-surface-2)]"

/** The phone's conversation list, as the approved prototype draws it. */
export function HomeMobileSessions(props: {
  records: readonly HomeSessionRecord[]
  searchRecords: readonly HomeSessionRecord[]
  searchOlder: (search: string, signal: AbortSignal) => Promise<HomeSessionRecord[]>
  lookup: (id: string, signal: AbortSignal) => Promise<HomeSessionRecord | undefined>
  listView: HomeSessionsListView
  server: ServerConnection.Key
  device: string
  data: Data
  online: boolean
  canCreate: boolean
  onCreate: () => void
  onOpen: (session: SessionInfo) => void
  onRetry: () => void
}) {
  const language = useLanguage()
  const [query, setQuery] = createSignal("")
  let input: HTMLInputElement | undefined

  // The keyed parent remounts the search with the device. Never show the last query's remote results while typing.
  const value = createMemo(() => query().trim())
  const [settled, setSettled] = createSignal("")

  createEffect(() => {
    const text = value()
    const timer = setTimeout(() => setSettled(text), 250)

    onCleanup(() => clearTimeout(timer))
  })

  const older = useQuery(() => {
    const text = value()

    return {
      queryKey: ["phone-session-search", props.server, text],
      enabled: props.online && !!text && text === settled(),
      retry: false,
      gcTime: 30_000,
      queryFn: async ({ signal }) => {
        const deadline = "any" in AbortSignal ? AbortSignal.any([signal, AbortSignal.timeout(12_000)]) : signal

        if (!looksLikeSessionID(text)) return props.searchOlder(text, deadline)
        const match = await props.lookup(text, deadline)

        return match ? [match] : []
      },
      select: (records) => () => records,
    }
  })

  const searching = () => !!value() && (value() !== settled() || older.isFetching)

  const ids = createMemo(() => props.records.map((record) => record.session.id))

  const filtered = createMemo(() => {
    const term = value().toLowerCase()

    if (!term) return props.records
    const matches = new Map<string, HomeSessionRecord>()

    for (const record of [...props.records, ...props.searchRecords]) {
      const fields = [sessionLabel(record.session), record.projectName, record.session.id]

      if (fields.some((text) => text.toLowerCase().includes(term))) matches.set(record.session.id, record)
    }

    if (!older.isPending && older.data) {
      for (const record of older.data()) {
        if (!matches.has(record.session.id)) matches.set(record.session.id, record)
      }
    }

    return [...matches.values()]
  })

  const previews = createPreviewLoader({ data: props.data, ids })
  const loading = () => props.listView.status === "loading"
  const lost = () => !props.online || props.listView.status === "unavailable" || props.listView.status === "error"

  return (
    <div data-slot="home-mobile-sessions" class="relative flex min-h-0 flex-1 flex-col bg-[color:var(--phone-bg)]">
      <div class="px-4 pb-2 pt-2">
        <div class="flex h-11 min-w-0 items-center gap-2 rounded-[14px] border border-transparent bg-[color:var(--phone-surface-2)] ps-3 pe-1 text-[color:var(--phone-muted)] focus-within:border-[color:var(--phone-accent)]">
          <Icon name="magnifying-glass" class="size-4 shrink-0" />
          <input
            ref={input}
            type="text"
            enterkeyhint="search"
            dir="auto"
            class="min-w-0 flex-1 border-0 bg-transparent text-[16px] text-[color:var(--phone-fg)] outline-none placeholder:text-[color:var(--phone-muted)]"
            placeholder={language.t("home.sessions.search.placeholder")}
            aria-label={language.t("home.sessions.search.placeholder")}
            value={query()}
            onInput={(event) => setQuery(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.isComposing) return

              if (event.key === "Escape") setQuery("")

              if (event.key === "Enter") event.currentTarget.blur()
            }}
          />
          <Show when={searching()}>
            <Loader class="size-4" />
          </Show>
          <Show when={query()}>
            <button
              type="button"
              aria-label={language.t("common.clear")}
              class="flex size-9 shrink-0 items-center justify-center rounded-full"
              onClick={() => {
                setQuery("")
                input?.focus({ preventScroll: true })
              }}
            >
              <Icon name="close" class="size-4" />
            </button>
          </Show>
        </div>
      </div>
      <div
        data-scrollable
        data-slot="home-mobile-list"
        class="min-h-0 flex-1 overflow-y-auto px-2 pb-24 pt-1"
        classList={{ "opacity-35 pointer-events-none": lost() && !loading() }}
      >
        <Switch>
          <Match when={loading()}>
            <div class={skeletonRow} />
            <div class={skeletonRow} />
            <div class={skeletonRow} />
            <div class={skeletonRow} />
          </Match>
          <Match when={value() && filtered().length === 0}>
            <div role="status" class="break-words px-3 pt-6 text-center text-[14px] text-[color:var(--phone-muted)]">
              <Show when={!searching()}>
                {older.isError
                  ? language.t("home.sessions.load.failed")
                  : language.t("home.sessions.search.noResults", { query: value() })}
              </Show>
            </div>
          </Match>
          <Match when={filtered().length === 0}>
            <div class="flex h-full flex-col items-center justify-center gap-4 text-[color:var(--phone-muted)]">
              <Icon name="phone-message" class="size-11" />
            </div>
          </Match>
          <Match when={true}>
            <For each={filtered()}>
              {(record) => <MobileSessionRow record={record} loaded={previews.loaded} {...props} />}
            </For>
          </Match>
        </Switch>
      </div>
      <Show when={props.canCreate && props.online && !loading()}>
        <button
          type="button"
          data-action="home-mobile-new"
          aria-label={language.t("command.session.new")}
          class="absolute bottom-[calc(env(safe-area-inset-bottom,0px)+16px)] end-4 z-[5] flex size-14 items-center justify-center rounded-full bg-[color:var(--phone-accent)] text-[color:var(--phone-on-accent)] shadow-[0_4px_14px_rgba(0,0,0,0.28)]"
          onClick={props.onCreate}
        >
          <Icon name="phone-plus" class="size-[26px]" />
        </button>
      </Show>
      <Show when={lost() && !loading()}>
        <div
          data-slot="home-mobile-offline"
          role="alert"
          class="absolute inset-0 z-[6] flex flex-col items-center justify-center gap-3.5 bg-[color-mix(in_srgb,var(--phone-bg)_88%,transparent)] px-6 text-center text-[14px] text-[color:var(--phone-muted)]"
        >
          <Icon name="phone-wifi-off" class="size-10" />
          <div>{language.t("home.mobile.offline", { device: props.device })}</div>
          <button
            type="button"
            data-action="home-mobile-retry"
            aria-label={language.t("home.mobile.offline.retry")}
            class="flex size-[52px] items-center justify-center rounded-full bg-[color:var(--phone-surface-2)] text-[color:var(--phone-fg)]"
            onClick={props.onRetry}
          >
            <Icon name="phone-rotate" class="size-6" />
          </button>
        </div>
      </Show>
    </div>
  )
}

function MobileSessionRow(props: {
  record: HomeSessionRecord
  server: ServerConnection.Key
  data: Data
  loaded: (id: string) => boolean
  onOpen: (session: SessionInfo) => void
}) {
  const language = useLanguage()
  const session = () => props.record.session

  const status = useSessionTabAvatarState(
    () => props.server,
    () => session().id,
    () => true,
    session,
  )

  const pending = useSessionPendingCount({
    server: () => props.server,
    sessionID: () => session().id,
    snapshot: session,
  })

  const preview = createMemo(() =>
    props.loaded(session().id) ? lastMessageText(props.data.session.message.list(session().id) ?? []) : undefined,
  )

  const line = createMemo(
    () => [props.record.projectName, preview()].filter(Boolean).join(" · ") || language.t("home.mobile.preview.none"),
  )

  return (
    <button
      type="button"
      data-component="home-session-row"
      data-session-id={session().id}
      class="flex min-h-[68px] w-full items-center gap-3 rounded-[14px] px-3 py-2 text-start text-[length:var(--phone-font-size)] leading-[1.5] text-[color:var(--phone-fg)] hover:bg-[color:var(--phone-surface-2)]"
      onClick={() => props.onOpen(session())}
    >
      <span class="min-w-0 flex-1">
        <b class="block truncate [font-weight:600]">{sessionLabel(session())}</b>
        <small class="block truncate text-[0.87em] text-[color:var(--phone-muted)]">{line()}</small>
      </span>
      <span class="flex shrink-0 flex-col items-end gap-1 text-[0.8em] text-[color:var(--phone-muted)]">
        <span>
          {getRelativeTime(
            new Date(session().time.updated ?? session().time.created).toISOString(),
            language.t,
            language.intl(),
          )}
        </span>
        <Show
          when={pending() > 0}
          fallback={
            <Show when={status.loading()}>
              <i class="block size-3.5 animate-spin rounded-full border-2 border-[color:var(--phone-line)] border-t-[color:var(--phone-accent)] motion-reduce:animate-none" />
            </Show>
          }
        >
          <PendingBadge count={pending()} />
        </Show>
      </span>
    </button>
  )
}
