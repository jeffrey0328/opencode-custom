import { Button } from "@opencode/ui/button"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitle } from "@opencode/ui/dialog"
import { TextInput } from "@opencode/ui/text-input"
import { usePlugin, type IpcClient } from "@opencode/plugin/gui"
import { createMemo, createSignal, onCleanup, Show, untrack } from "solid-js"
import type { Computers } from "./contract"
import type definition from "./index"
import { createJoinState, transitionJoin, viewJoin, type JoinEffect, type JoinEvent } from "./join-machine"

export default function Join(props: { client: IpcClient<typeof Computers.spec>; close: () => void }) {
  const ctx = usePlugin<typeof definition>()
  const [state, setState] = createSignal(createJoinState())
  const view = createMemo(() => viewJoin(state()))
  const requests = new Map<number, { controller: AbortController; timer: ReturnType<typeof setTimeout> }>()

  const dispatch = (event: JoinEvent) => {
    const previous = untrack(state)
    const next = transitionJoin(previous, event)

    if (next.state !== previous) setState(next.state)
    next.effects.forEach(run)
  }

  const run = (effect: JoinEffect) => {
    if (effect.type === "close") return props.close()

    if (effect.type === "abort") {
      const request = requests.get(effect.attempt)
      requests.delete(effect.attempt)
      clearTimeout(request?.timer)
      request?.controller.abort()

      return
    }

    const controller = new AbortController()
    const attempt = effect.attempt
    // The join waits for the other computer's confirmation, so it outlives the ordinary operations' bound.
    requests.set(attempt, { controller, timer: setTimeout(() => dispatch({ type: "timeout", attempt }), 90_000) })
    const signal = AbortSignal.any([ctx.signal, controller.signal])

    try {
      void props.client.join(effect.link, { signal }).then(
        () => dispatch({ type: "succeeded", attempt }),
        () => dispatch({ type: "failed", attempt }),
      )
    } catch {
      dispatch({ type: "failed", attempt })
    }
  }

  onCleanup(() => dispatch({ type: "disposed" }))

  return (
    <Dialog fit>
      <DialogHeader>
        <DialogTitle>{ctx.t("join.title")}</DialogTitle>
      </DialogHeader>
      <DialogBody class="flex flex-col gap-4 px-6 py-4">
        <p class="text-text-weak">{ctx.t("join.description")}</p>
        <div class="flex flex-col gap-2">
          <label for="join-link">{ctx.t("join.link")}</label>
          <TextInput
            id="join-link"
            value={view().link}
            autocomplete="off"
            disabled={view().busy}
            placeholder={ctx.t("join.placeholder")}
            onInput={(event) => dispatch({ type: "edit", link: event.currentTarget.value })}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.isComposing) return
              event.preventDefault()
              dispatch({ type: "submit" })
            }}
          />
        </div>
        <Show when={view().error}>
          {(error) => (
            <p role="alert" class="text-text-danger-base">
              {ctx.t(error() === "timeout" ? "join.timeout" : "join.failed")}
            </p>
          )}
        </Show>
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" onClick={() => props.close()}>
          {ctx.t("join.cancel")}
        </Button>
        <Button disabled={view().disabled} onClick={() => dispatch({ type: "submit" })}>
          {view().busy ? ctx.t("join.connecting") : ctx.t("join.connect")}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}
