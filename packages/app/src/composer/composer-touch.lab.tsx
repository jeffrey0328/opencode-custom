import { For, Show, createEffect, createMemo, createUniqueId, on, onCleanup, onMount } from "solid-js"
import { createStore } from "solid-js/store"
import type { ModelKey, ModelSelection } from "@/providers/models/selection"
import { useSettings } from "@/settings/model"
import { SessionQueuePanel } from "@/session/composer/queue-panel"
import type { SessionQueueView } from "@/session/composer/queue"
import type { QueueRow } from "@/session/composer/queue-machine"
import { createMediaQuery } from "@solid-primitives/media"
import "@/shell/mobile-theme.css"
import { LAB_MODEL } from "@opencode/session-ui/lab"
import { Composer } from "./composer"
import type { ComposerModel } from "./model"
import { createComposerEditor } from "./editor/interaction"
import type { ComposerPersistedState, ComposerSuggestion } from "./types"
import { promptLength } from "./prompt-parts"

// Every state of the real composer on a phone. On a touch device the composer shows its touch bar and Return only
// adds a line; anywhere else the same page shows the desktop toolbar, which is the point.

const states = [
  { id: "new-empty", name: "New session, empty" },
  { id: "dictation", name: "Dictation with term corrections" },
  { id: "new-draft", name: "New session, draft" },
  { id: "idle-draft", name: "Idle session, draft" },
  { id: "working", name: "Working, empty (Stop)" },
  { id: "steer", name: "Working + draft, steer first" },
  { id: "queue", name: "Working + draft, queue first" },
  { id: "editing", name: "Editing a queued prompt" },
  { id: "shell", name: "Shell command" },
  { id: "sending", name: "Sending" },
  { id: "suggestions", name: "Slash suggestions open" },
  { id: "context", name: "Context suggestions open" },
] as const

type State = (typeof states)[number]["id"]

const drafts: Record<State, string> = {
  "new-empty": "",
  dictation: "",
  "new-draft": "Add a touch bar to the composer",
  "idle-draft": "Now run the focused tests",
  working: "",
  steer: "Also post the PR link in the thread",
  queue: "After that, update the changelog",
  editing: "Rename the flag before merging",
  shell: "bun test composer",
  sending: "Ship it",
  suggestions: "",
  context: "",
}

const selectedModel = {
  id: LAB_MODEL.id,
  providerID: LAB_MODEL.providerID,
  api: { id: LAB_MODEL.id, url: "https://opencode.ai", npm: "@ai-sdk/anthropic" },
  name: "Claude Opus 5.5",
  family: "claude-opus",
  capabilities: {
    temperature: true,
    reasoning: true,
    attachment: true,
    toolcall: true,
    input: { text: true, audio: false, image: true, video: false, pdf: true },
    output: { text: true, audio: false, image: false, video: false, pdf: false },
    interleaved: true,
  },
  cost: { input: 3, output: 15, cache: { read: 0.3, write: 3.75 } },
  limit: { context: 200_000, output: 64_000 },
  status: "active",
  options: {},
  headers: {},
  release_date: "2026-05-22",
  variants: { medium: {}, high: {} },
  provider: { id: LAB_MODEL.providerID, name: "OpenCode", source: "custom", env: [], options: {}, models: {} },
  latest: true,
} satisfies NonNullable<ReturnType<ModelSelection["current"]>>

const catalog = [
  selectedModel,
  ...Object.entries({ "4.1": "2025-08-05", "4.5": "2025-11-24", "4.6": "2026-02-05" }).map(([version, released]) => {
    const id = `claude-opus-${version.replace(".", "-")}`

    return {
      ...selectedModel,
      id,
      name: `Claude Opus ${version}`,
      api: { ...selectedModel.api, id },
      release_date: released,
      latest: false,
    }
  }),
]

const commands: ComposerSuggestion[] = [
  { id: "command.review", kind: "command", label: "/review", trigger: "review", title: "Review changes" },
  { id: "command.test", kind: "command", label: "/test", trigger: "test", title: "Run tests" },
  { id: "command.compact", kind: "command", label: "/compact", trigger: "compact", title: "Compact the session" },
]

const context: ComposerSuggestion[] = [
  {
    id: "file:src/composer/editor/editor.tsx",
    kind: "file",
    recent: true,
    label: "src/composer/editor/editor.tsx",
    path: "src/composer/editor/editor.tsx",
    mention: {
      type: "file",
      path: "src/composer/editor/editor.tsx",
      content: "@src/composer/editor/editor.tsx",
      start: 0,
      end: 0,
    },
  },
]

const text = (content: string): ComposerPersistedState["prompt"] => [
  { type: "text", content, start: 0, end: content.length },
]

function TouchComposer(props: { state: State }) {
  const settings = useSettings()
  const phone = createMediaQuery("(max-width: 767px)")
  const working = ["working", "steer", "queue", "editing"].includes(props.state)

  const [session, setSession] = createStore<{ working: boolean; fresh: boolean; log: string[]; variant: string }>({
    working,
    fresh: props.state.startsWith("new") || props.state === "dictation",
    log: [],
    variant: "high",
  })

  const prompt = text(drafts[props.state])

  const [draft, setDraft] = createStore<ComposerPersistedState>({
    prompt,
    cursor: promptLength(prompt),
    mode: props.state === "shell" ? "shell" : "normal",
    model: { providerID: LAB_MODEL.providerID, modelID: LAB_MODEL.id, variant: "high" },
    context: { items: [] },
  })

  const blank = () => !draft.prompt.some((part) => "content" in part && part.content.trim())
  const record = (entry: string) => setSession("log", (log) => [...log, entry])
  const row = (value: string) => ({ id: createUniqueId(), text: value, attachments: 0, quotes: 0 })
  const initial = props.state === "editing" ? row(drafts.editing) : undefined

  const [pending, setPending] = createStore<{ rows: QueueRow[]; editing?: string }>({
    rows: initial ? [initial] : [],
    editing: initial?.id,
  })

  const load = (value: string) => setDraft({ prompt: text(value), cursor: value.length })

  const remove = (id: string) => {
    setPending("rows", (rows) => rows.filter((item) => item.id !== id))

    if (pending.editing === id) setPending("editing", undefined)
  }

  const panel: SessionQueueView = {
    rows: () => pending.rows,
    editing: () => pending.editing,
    working: () => session.working,
    busy: () => false,
    remove,
    steer(id) {
      const item = pending.rows.find((entry) => entry.id === id)

      if (!item) return
      record(item.text)
      remove(id)
    },
    undo(id) {
      const item = pending.rows.find((entry) => entry.id === id)

      if (!item) return
      editor.insertText(item.text)
      remove(id)
    },
    edit(id) {
      const item = pending.rows.find((entry) => entry.id === id)

      if (!item) return false
      setPending("editing", id)
      load(item.text)

      return true
    },
    reorder: (ids) => setPending("rows", ids.flatMap((id) => pending.rows.filter((entry) => entry.id === id))),
  }

  const queue = {
    count: () => pending.rows.length,
    undoing: () => false,
    delivery: () => {
      if (pending.editing) return "queue" as const

      if (phone()) return settings.general.followUpBehavior()

      return props.state === "queue" ? ("queue" as const) : ("steer" as const)
    },
    alternate: () => (props.state === "queue" ? ("steer" as const) : ("queue" as const)),
    editing: panel.editing,
    confirmEdit: (delivery: "steer" | "queue") => record(`Edited queued prompt, ${delivery}`),
    cancelEdit: () => record("Cancelled the edit"),
    editFirst: () => false,
    first() {},
    steerFirst() {},
  }

  const editor = createComposerEditor({
    store: [draft, setDraft],
    commands: () => commands,
    context: () => context,
    searchContextFiles: () => context,
    view: {
      proofread:
        props.state === "dictation"
          ? async () => {
              // Leave time to edit the raw draft before the example corrections arrive.
              await new Promise((resolve) => setTimeout(resolve, 1500))

              return JSON.stringify([
                { raw: "手机段", text: "手机端" },
                { raw: "输入矿", text: "输入框" },
                { raw: "明天，不对，后天", text: "后天" },
              ])
            }
          : undefined,
      placeholder: () =>
        session.working
          ? "Add follow-up, / for commands, @ for context…"
          : "Ask anything, / for commands, @ for context…",
      variant: {
        options: () => [
          { id: "default", label: "default" },
          { id: "medium", label: "Medium" },
          { id: "high", label: "High" },
        ],
        current: () => session.variant,
        onSelect: (variant) => setSession("variant", variant),
      },
      submit: {
        stopping: () => session.working && blank(),
        working: () => session.working,
        busy: () => props.state === "sending",
        get queue() {
          return session.working ? queue : undefined
        },
        onSubmit: (options) => {
          const value = draft.prompt.map((part) => ("content" in part ? part.content : "")).join("")
          const delivery = session.working ? (options?.alternate ? queue.alternate() : queue.delivery()) : "send"

          if (delivery === "queue") {
            const id = pending.editing

            setPending("rows", (rows) =>
              id ? rows.map((entry) => (entry.id === id ? { ...entry, text: value } : entry)) : [...rows, row(value)],
            )
            setPending("editing", undefined)
          }

          if (delivery !== "queue") record(value)
          load("")
          setSession({ fresh: false, working: true })
        },
        onStop: () => {
          record("Stop: interrupted the session")
          setSession("working", false)
        },
      },
    },
  })

  const current = () => catalog.find((item) => item.id === draft.model?.modelID) ?? selectedModel

  const selection = {
    ready: Object.assign(() => true, { promise: undefined }),
    key: () => ({ providerID: current().provider.id, modelID: current().id }),
    current,
    recent: () => [selectedModel],
    favorite: { list: () => [], toggle() {} },
    list: () => catalog,
    cycle() {},
    set(key: ModelKey | undefined) {
      if (key) setDraft("model", key)
    },
    visible: (key: ModelKey) => key.modelID === selectedModel.id,
    setVisibility() {},
    variant: {
      configured: () => "high",
      current: () => session.variant,
      list: () => ["medium", "high"],
      set: (variant: string | undefined) => setSession("variant", variant ?? "high"),
      cycle() {},
    },
  } satisfies ModelSelection

  const model = { ...editor, model: { selection, paid: true, loading: false } } satisfies ComposerModel

  onMount(() => {
    if (props.state === "suggestions") editor.openCommands()

    if (props.state === "context") editor.openContext()
  })

  return (
    <>
      <div class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-3" data-scrollable>
        <Show
          when={!session.fresh}
          fallback={<p class="m-auto text-14-regular text-v2-text-text-faint">New session · opencode / dev</p>}
        >
          <p class="text-14-regular text-v2-text-text-base">
            Recorded the session-layer split as deferred, so it won't come up again as an open question.
          </p>
          <div class="self-end max-w-[80%] rounded-2xl bg-v2-background-bg-layer-02 px-3.5 py-2.5 text-14-regular">
            Keep that slack thread updated as PRs are merged
          </div>
        </Show>
        <For each={session.log}>
          {(entry) => (
            <output class="self-end max-w-[80%] whitespace-pre-wrap rounded-2xl border border-v2-border-border-base px-3.5 py-2.5 text-13-regular text-v2-text-text-muted">
              {entry}
            </output>
          )}
        </For>
        <Show when={session.working}>
          <span class="text-13-regular text-v2-text-text-faint">Working…</span>
        </Show>
      </div>
      <div class="shrink-0 px-2 pb-2">
        <SessionQueuePanel queue={panel} />
        <Composer model={model} borderUnderlay voiceContext={() => props.state === "dictation" ? "调整手机端的输入框" : ""} />
      </div>
    </>
  )
}

function TouchStates(props: { state: State }) {
  const [view, setView] = createStore({ state: props.state, generation: 0 })
  createEffect(
    on(
      () => props.state,
      (state) => setView("state", state),
      { defer: true },
    ),
  )
  const touch = matchMedia("(hover: none) and (pointer: coarse)")
  const [device, setDevice] = createStore({ touch: touch.matches })
  const sync = () => setDevice("touch", touch.matches)
  touch.addEventListener("change", sync)
  onCleanup(() => touch.removeEventListener("change", sync))
  const key = createMemo(() => `${view.state}:${view.generation}`)

  return (
    <div
      data-component="composer-touch-states"
      class="flex h-dvh flex-col bg-v2-background-bg-deep text-v2-text-text-base"
      style={{ "max-width": "430px", margin: "0 auto" }}
    >
      <header class="flex shrink-0 items-center gap-2 border-b border-v2-border-border-base px-3 py-2">
        <select
          aria-label="Composer state"
          class="h-9 min-w-0 flex-1 rounded-md border border-v2-border-border-base bg-v2-background-bg-base px-2 text-14-regular"
          value={view.state}
          onChange={(event) => {
            const next = states.find((state) => state.id === event.currentTarget.value)

            if (next) setView({ state: next.id, generation: view.generation + 1 })
          }}
        >
          <For each={states}>{(state) => <option value={state.id}>{state.name}</option>}</For>
        </select>
        <button
          type="button"
          class="h-9 rounded-md border border-v2-border-border-base px-3 text-14-regular"
          onClick={() => setView("generation", view.generation + 1)}
        >
          Reset
        </button>
        <span data-slot="touch-device" class="font-mono text-12-regular text-v2-text-text-faint">
          {device.touch ? "touch" : "mouse"}
        </span>
      </header>
      <Show keyed when={key()}>
        <TouchComposer state={view.state} />
      </Show>
      {/* Stands in for the shell's slot, so the touch bar docks to the bottom as it does in the app. */}
      <div data-slot="composer-touch-bar-mount" class="shrink-0" />
    </div>
  )
}

export default {
  title: "OpenCode/Composer/Touch",
  parameters: { layout: "fullscreen" },
  args: { state: "steer" },
  argTypes: { state: { control: "select", options: states.map((state) => state.id) } },
  render: (args: { state: State }) => <TouchStates state={args.state} />,
}

export const States = {}
