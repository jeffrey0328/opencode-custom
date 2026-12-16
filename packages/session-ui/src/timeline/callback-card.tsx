// The inline callback row: background callbacks (subagent reports, finished commands, generation jobs, watched
// sessions, webhook events) read as compact text lines, one per callback, like the tool lines around them. Full
// callback content opens in a dialog, so the timeline never grows tall from long reports.

import type { SessionMessageInfo } from "@opencode/client/promise"
import { useDialog } from "@opencode/ui/context/dialog"
import { useI18n } from "@opencode/ui/context/i18n"
import { Button } from "@opencode/ui/button"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitleGroup } from "@opencode/ui/dialog"
import { Icon, type IconProps } from "@opencode/ui/icon"
import { IconButton } from "@opencode/ui/icon-button"
import { For, Show, createMemo, createSignal, type Accessor } from "solid-js"
import { useData } from "../context"
import { taskAgentName } from "../tools/tool-renderer"
import { callbackEntry, type CallbackEntry, type CallbackKind, type CallbackState } from "./callback"
import "./callback-card.css"

export type CallbackCardProps = {
  messageIDs: readonly string[]
  messageByID: Accessor<ReadonlyMap<string, SessionMessageInfo>>
  /** Scrolls to and expands the tool call a background shell reports, as the activity pills do. */
  revealPart?: (target: string) => boolean
  /** The timeline row's horizontal inset, so the inline line aligns with the notices around it. */
  class?: string
}

const kindIcon: Record<CallbackKind, IconProps["name"]> = {
  subagent: "task",
  shell: "terminal",
  webhook: "globe",
  session: "comment",
  generation: "photo",
}

const stateKey = {
  running: "ui.sessionTimeline.callback.state.running",
  completed: "ui.sessionTimeline.callback.state.completed",
  error: "ui.sessionTimeline.callback.state.error",
  cancelled: "ui.sessionTimeline.callback.state.cancelled",
} satisfies Record<CallbackState, string>

/** Command output and scripts read as code; child replies, events and job notices read as prose. */
function asCode(entry: CallbackEntry) {
  return entry.kind === "shell" || (entry.kind === "generation" && entry.type === "script")
}

function kindLabel(i18n: ReturnType<typeof useI18n>, entry: CallbackEntry) {
  switch (entry.kind) {
    case "subagent":
      return i18n.t("ui.sessionTimeline.callback.kind.subagent")
    case "shell":
      return i18n.t("ui.sessionTimeline.callback.kind.shell")
    case "webhook":
      return i18n.t("ui.sessionTimeline.callback.kind.webhook")
    case "session":
      return i18n.t("ui.sessionTimeline.callback.kind.session")
    case "generation":
      return i18n.t("ui.sessionTimeline.callback.kind.generation")
  }
}

function stateLabel(i18n: ReturnType<typeof useI18n>, entry: CallbackEntry) {
  return i18n.t(stateKey[entry.state])
}

function entryTitle(i18n: ReturnType<typeof useI18n>, data: ReturnType<typeof useData>, entry: CallbackEntry) {
  switch (entry.kind) {
    case "subagent":
      return entry.title ?? taskAgentName(entry.agent, data.store.agent) ?? i18n.t("ui.tool.agent.default")
    case "shell":
      return entry.command ?? i18n.t("ui.tool.shell")
    case "session":
      return data.store.session.find((item) => item.id === entry.watched)?.title ?? entry.watched ?? entry.title ?? ""
    case "webhook":
      return entry.title ?? ""
    case "generation":
      return entry.title ?? ""
  }
}

function entryIcon(entry: CallbackEntry): IconProps["name"] {
  if (entry.kind === "generation") {
    if (entry.type === "video") return "outline-video"

    if (entry.type === "script") return "code"
  }

  return kindIcon[entry.kind]
}

export function CallbackCard(props: CallbackCardProps) {
  const i18n = useI18n()
  const data = useData()
  const dialog = useDialog()

  const entries = createMemo(() =>
    props.messageIDs
      .map((id) => {
        const message = props.messageByID().get(id)

        return message ? callbackEntry(message) : undefined
      })
      .filter((entry) => entry !== undefined),
  )

  const open = (index: number) => {
    dialog.show(() => <CallbackDialog entries={entries()} index={index} revealPart={props.revealPart} />)
  }

  return (
    <div data-component="callback-card" class={props.class}>
      <For each={entries()}>
        {(entry, index) => (
          <button
            type="button"
            data-component="callback-entry"
            data-kind={entry.kind}
            data-state={entry.state}
            onClick={() => open(index())}
          >
            <span data-slot="callback-entry-icon">
              <Icon name={entryIcon(entry)} size="small" />
            </span>
            <span data-slot="callback-entry-kind">{kindLabel(i18n, entry)}</span>
            <span data-slot="callback-entry-separator" aria-hidden="true">
              ·
            </span>
            <span data-slot="callback-entry-title" dir="auto" data-code={asCode(entry) || undefined}>
              {entryTitle(i18n, data, entry)}
            </span>
          </button>
        )}
      </For>
    </div>
  )
}

function CallbackDialog(props: {
  entries: readonly CallbackEntry[]
  index: number
  revealPart?: (target: string) => boolean
}) {
  const i18n = useI18n()
  const data = useData()
  const [index, setIndex] = createSignal(props.index)
  const entry = createMemo(() => props.entries[index()])
  const childID = createMemo(() => (entry()?.kind === "subagent" ? entry()?.childID : undefined))
  const shellID = createMemo(() => (entry()?.kind === "shell" ? entry()?.shellID : undefined))
  const many = () => props.entries.length > 1

  return (
    <Dialog size="large" fit>
      <DialogHeader>
        <DialogTitleGroup
          title={
            <span data-slot="callback-dialog-title">
              <Show when={entry()}>
                {(value) => (
                  <>
                    <Icon name={entryIcon(value())} size="normal" />
                    {kindLabel(i18n, value())}
                  </>
                )}
              </Show>
            </span>
          }
          description={
            <Show when={entry()}>
              {(value) => (
                <span data-slot="callback-dialog-meta">
                  <span data-slot="callback-dialog-state" data-state={value().state}>
                    {stateLabel(i18n, value())}
                  </span>
                  <span dir="auto" data-code={asCode(value()) || undefined}>
                    {entryTitle(i18n, data, value())}
                  </span>
                  <span data-slot="callback-dialog-time">
                    {new Date(value().time).toLocaleString([], {
                      year: "numeric",
                      month: "2-digit",
                      day: "2-digit",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </span>
              )}
            </Show>
          }
        />
      </DialogHeader>
      <DialogBody class="callback-dialog-body">
        <Show when={entry()}>
          {(value) => (
            <div data-slot="callback-dialog-content" data-scrollable data-code={asCode(value()) || undefined}>
              {value().body || i18n.t("ui.sessionTimeline.callback.empty")}
            </div>
          )}
        </Show>
      </DialogBody>
      <DialogFooter>
        <Show when={childID()}>
          {(id) => (
            <Button variant="ghost" size="normal" onClick={() => data.navigateToSession?.(id())}>
              {i18n.t("ui.sessionTimeline.callback.openSession")}
            </Button>
          )}
        </Show>
        <Show when={shellID()}>
          {(id) => (
            <Button variant="ghost" size="normal" onClick={() => props.revealPart?.(id())}>
              {i18n.t("ui.sessionTimeline.callback.viewOutput")}
            </Button>
          )}
        </Show>
        <Show when={many()}>
          <span class="ms-auto flex items-center gap-1.5">
            <IconButton
              variant="ghost"
              size="normal"
              icon={<Icon name="chevron-left" size="normal" />}
              aria-label={i18n.t("ui.sessionTimeline.callback.previous")}
              disabled={index() === 0}
              onClick={() => setIndex((value) => Math.max(0, value - 1))}
            />
            <IconButton
              variant="ghost"
              size="normal"
              icon={<Icon name="chevron-right" size="normal" />}
              aria-label={i18n.t("ui.sessionTimeline.callback.next")}
              disabled={index() === props.entries.length - 1}
              onClick={() => setIndex((value) => Math.min(props.entries.length - 1, value + 1))}
            />
          </span>
        </Show>
      </DialogFooter>
    </Dialog>
  )
}