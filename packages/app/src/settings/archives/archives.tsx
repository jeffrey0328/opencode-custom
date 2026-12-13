import { createMemo, createSignal, For, onCleanup, Show, type JSX } from "solid-js"
import { createStore } from "solid-js/store"
import { useQuery, useQueryClient } from "@tanstack/solid-query"
import type { SessionInfo } from "@opencode/client/promise"
import { Button } from "@opencode/ui/button"
import { Dialog, DialogFooter, DialogHeader, DialogTitleGroup } from "@opencode/ui/dialog"
import { useDialog } from "@opencode/ui/context/dialog"
import { displayName } from "@opencode/ui/project-avatar"
import { Loader } from "@opencode/ui/loader"
import { useLanguage } from "@/runtime/i18n/language"
import { useServer } from "@/runtime/server/current"
import { listAllSessions } from "@/session/list"
import { sessionLabel } from "@/session/title"
import { sessionTreeIDs } from "@/session/requests/session-request-tree"
import { notifySessionTabsRemoved } from "@/shell/titlebar/session-events"
import { errorMessage } from "@/shell/layout/helpers"
import { showToast } from "@/shell/notifications/toast"
import { moveInboxSession } from "@/shell/titlebar/inbox-archive"
import { transitionArchive, type ArchiveState } from "./machine"
import "@/settings/settings.css"
import "./archives.css"

export function SettingsArchives(props: { headerAction?: JSX.Element }) {
  const language = useLanguage()
  const server = useServer()
  const dialog = useDialog()
  const client = useQueryClient()
  const [state, setState] = createStore({ search: "" })
  const [operation, setOperation] = createSignal<ArchiveState>({ status: "idle", attempt: 0 })
  const timers = new Set<ReturnType<typeof setTimeout>>()

  const dispatch = (event: Parameters<typeof transitionArchive>[1]) =>
    setOperation((state) => transitionArchive(state, event))

  onCleanup(() => {
    timers.forEach(clearTimeout)
    dispatch({ type: "disposed" })
  })
  const key = [server.ctx.sdk.scope, "settings-archives"] as const

  const query = useQuery(() => ({
    queryKey: key,
    enabled: server.ctx.sdk.connection.status() === "connected",
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      listAllSessions(server.ctx.sdk.api.session, { parentID: null, archived: true, order: "desc" }, { signal }),
    retry: false,
    refetchOnMount: true,
  }))

  const refresh = () => void client.invalidateQueries({ queryKey: key, exact: true })
  onCleanup(server.ctx.data.on("session.archived", refresh))
  onCleanup(server.ctx.data.on("session.unarchived", refresh))
  onCleanup(server.ctx.data.on("session.deleted", refresh))

  const sessions = createMemo(() =>
    server.ctx.data.session
      .apply(query.data ?? [])
      .filter((session) => session.time.archived !== undefined && !session.parentID),
  )

  const project = (session: SessionInfo) =>
    displayName(server.ctx.projects.forSession(session) ?? { worktree: session.location.directory })

  const filtered = createMemo(() => {
    const search = state.search.trim().toLowerCase()

    return sessions().filter((session) => `${sessionLabel(session)} ${project(session)}`.toLowerCase().includes(search))
  })

  const restore = async (session: SessionInfo) => {
    if (operation().status !== "idle") return
    dispatch({ type: "start" })
    const attempt = operation().attempt

    try {
      await server.ctx.sdk.api.session.update(
        { sessionID: session.id, archived: false },
        { signal: AbortSignal.timeout(30_000) },
      )
      const activeKey = ["inbox-sessions", server.conn] as const
      const archivedKey = ["inbox-archived-sessions", server.conn] as const
      const active = client.getQueryData<SessionInfo[]>(activeKey)
      const archived = client.getQueryData<SessionInfo[]>(archivedKey)
      const moved = moveInboxSession({ active, archived, sessionID: session.id, archivedAt: undefined, known: session })

      if (moved.active !== active) client.setQueryData(activeKey, moved.active)

      if (moved.archived !== archived) client.setQueryData(archivedKey, moved.archived)
      client.setQueryData<SessionInfo[]>(key, (items) => items?.filter((item) => item.id !== session.id))
      refresh()
    } catch (cause) {
      showToast({
        title: language.t("settings.archives.restoreFailed"),
        description: errorMessage(cause, language.t("settings.archives.restoreFailed")),
      })
    } finally {
      dispatch({ type: "finished", attempt })
    }
  }

  const remove = async (session: SessionInfo) => {
    if (operation().status !== "idle") return
    dispatch({ type: "start" })
    const attempt = operation().attempt
    const ids = sessionTreeIDs(server.ctx.data.session.list(), session.id)

    try {
      const pending = server.ctx.data.session.remove(session.id).then(() => {
        notifySessionTabsRemoved({ server: server.key, directory: session.location.directory, sessionIDs: ids })
        refresh()
      })

      let timer: ReturnType<typeof setTimeout>

      const timeout = new Promise<"timeout">((resolve) => {
        timer = setTimeout(() => resolve("timeout"), 30_000)
        timers.add(timer)
      })

      const result = await Promise.race([pending.then(() => "done" as const), timeout]).finally(() => {
        clearTimeout(timer)
        timers.delete(timer)
      })

      if (result === "timeout") {
        showToast({ title: language.t("session.delete.failed.title"), description: language.t("settings.archives.deleteTimeout") })
      }
    } catch (cause) {
      showToast({
        title: language.t("session.delete.failed.title"),
        description: errorMessage(cause, language.t("session.delete.failed.title")),
      })
    } finally {
      dispatch({ type: "finished", attempt })
    }
  }

  const confirm = (session: SessionInfo) =>
    dialog.push(() => <DeleteDialog session={session} onDelete={() => void remove(session)} />)

  function DeleteDialog(props: { session: SessionInfo; onDelete: () => void }) {
    const child = useDialog()

    return (
      <Dialog fit>
        <DialogHeader hideClose>
          <DialogTitleGroup
            title={language.t("session.delete.title")}
            description={language.t("session.delete.confirm", { name: sessionLabel(props.session) })}
          />
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" autofocus onClick={() => child.close()}>
            {language.t("common.cancel")}
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              child.close()
              props.onDelete()
            }}
          >
            {language.t("session.delete.button")}
          </Button>
        </DialogFooter>
      </Dialog>
    )
  }

  return (
    <>
      <div class="settings-tab-header">
        <div class="settings-tab-header-row">
          <h2 class="settings-tab-title">{language.t("settings.archives.title")}</h2>
          <div class="settings-tab-header-actions">{props.headerAction}</div>
        </div>
      </div>
      <div class="settings-tab-body settings-archives">
        <p>{language.t("settings.archives.description")}</p>
        <input
          type="search"
          value={state.search}
          onInput={(event) => setState("search", event.currentTarget.value)}
          placeholder={language.t("settings.archives.search")}
          aria-label={language.t("settings.archives.search")}
        />
        <div class="settings-archives-list" data-focus-scope>
          <Show
            when={!query.isPending}
            fallback={
              <div class="settings-archives-empty">
                <Loader /> {language.t("settings.archives.loading")}
              </div>
            }
          >
            <Show
              when={!query.isError}
              fallback={
                <div class="settings-archives-empty" role="alert">
                  {language.t("settings.archives.loadFailed")}{" "}
                  <Button size="small" onClick={() => void query.refetch()}>
                    {language.t("settings.archives.retry")}
                  </Button>
                </div>
              }
            >
              <Show
                when={filtered().length}
                fallback={
                  <div class="settings-archives-empty">
                    {language.t(sessions().length ? "settings.archives.noMatches" : "settings.archives.empty")}
                  </div>
                }
              >
                <For each={filtered()}>
                  {(session) => (
                    <div class="settings-archives-row">
                      <div class="settings-archives-name">
                        <span dir="auto">{sessionLabel(session)}</span>
                        <small dir="auto">{project(session)}</small>
                      </div>
                      <Button
                        size="small"
                        disabled={operation().status !== "idle"}
                        onClick={() => void restore(session)}
                      >
                        {language.t("settings.archives.restore")}
                      </Button>
                      <Button
                        size="small"
                        variant="danger"
                        disabled={operation().status !== "idle"}
                        onClick={() => void confirm(session)}
                      >
                        {language.t("session.delete.button")}
                      </Button>
                    </div>
                  )}
                </For>
              </Show>
            </Show>
          </Show>
        </div>
      </div>
    </>
  )
}
