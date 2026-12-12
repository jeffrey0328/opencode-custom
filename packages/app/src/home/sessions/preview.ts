import type { SessionMessageInfo } from "@opencode/client/promise"
import type { Data } from "@opencode/client/solid"
import { createEffect, createSignal, on, onCleanup, untrack } from "solid-js"
import { INITIAL_PREVIEW_STATE, transitionPreview, type PreviewState } from "./preview-machine"

/** Rows whose preview line is read; older rows show their project only. */
export const PREVIEW_ROWS = 40

/** The text of the newest message a person wrote or the agent answered with. */
export function lastMessageText(messages: readonly SessionMessageInfo[]) {
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index]

    if (message.type === "user" && message.text) return oneLine(message.text)

    if (message.type === "assistant") {
      const text = message.content.findLast((part) => part.type === "text")?.text

      if (text) return oneLine(text)
    }
  }
}

function oneLine(text: string) {
  return text.replace(/`/g, "").replace(/\s+/g, " ").trim()
}

/** Reads the newest page of the first rows through one queue, so a long list never fans its reads out at once. */
export function createPreviewLoader(input: { data: Data; ids: () => readonly string[] }) {
  const [state, setState] = createSignal<PreviewState>(INITIAL_PREVIEW_STATE)

  const dispatch = (event: Parameters<typeof transitionPreview>[1]) =>
    untrack(() => {
      const previous = state()
      const next = transitionPreview(previous, event)

      if (next.state !== previous) setState(next.state)

      for (const effect of next.effects)
        for (const id of effect.ids)
          void Promise.all([
            input.data.session.message.sync(id),
            input.data.session.permission.sync(id),
            input.data.session.form.sync(id),
          ])
            .catch(() => undefined)
            .finally(() => dispatch({ type: "settled", id }))
    })

  createEffect(on(input.ids, (ids) => dispatch({ type: "requested", ids: ids.slice(0, PREVIEW_ROWS) })))
  onCleanup(() => dispatch({ type: "disposed" }))

  return {
    /** Whether the row's newest page was read; until then the row has no preview to show. */
    loaded: (id: string) => state().loaded.has(id),
  }
}
