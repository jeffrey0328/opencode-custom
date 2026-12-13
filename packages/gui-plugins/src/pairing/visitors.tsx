import { createMemo, createSignal, For, onCleanup, Show, untrack } from "solid-js"
import { createKeyed, usePlugin, type IpcClient } from "@opencode/plugin/gui"
import type { Pairing } from "./contract"
import type definition from "./index"
import { createDispatch } from "./dispatch"
import {
  createVisitorsState,
  transitionVisitors,
  viewVisitors,
  type VisitorsEffect,
  type VisitorsEvent,
} from "./visitors-machine"

export function Visitors(props: {
  client: IpcClient<typeof Pairing.spec>
  enabled: boolean
  invite: () => void
  inviteDisabled: boolean
}) {
  const ctx = usePlugin<typeof definition>()
  const ui = ctx.ui
  const [state, setState] = createSignal(createVisitorsState())
  const view = createMemo(() => viewVisitors(state()))
  const requests = new Map<number, { controller: AbortController; timer: ReturnType<typeof setTimeout> }>()

  const dispatch = createDispatch({
    read: () => untrack(state),
    write: setState,
    transition: transitionVisitors,
    run: (effect: VisitorsEffect) => {
      if (effect.type === "abort") {
        const request = requests.get(effect.attempt)
        requests.delete(effect.attempt)
        clearTimeout(request?.timer)
        request?.controller.abort()

        return
      }

      const attempt = effect.attempt
      const fail = () => dispatch({ type: effect.type === "load" ? "load.failed" : "revoke.failed", attempt })
      const controller = new AbortController()
      requests.set(attempt, { controller, timer: setTimeout(fail, 15_000) })
      const signal = AbortSignal.any([ctx.signal, controller.signal])

      if (effect.type === "load")
        return void props.client
          .visitors({ signal })
          .then((visitors) => dispatch({ type: "loaded", attempt, visitors }), fail)
      void props.client.revokeVisitor(effect.id, { signal }).then(() => dispatch({ type: "revoked", attempt }), fail)
    },
    failed: (effect: VisitorsEffect): VisitorsEvent | undefined => {
      if (effect.type === "abort") return

      return {
        type: effect.type === "load" ? ("load.failed" as const) : ("revoke.failed" as const),
        attempt: effect.attempt,
      }
    },
  })

  // Remote access controls whether the external authorization list can be requested.
  createKeyed(
    () => props.enabled,
    () => dispatch({ type: "enabled", enabled: true }),
    { otherwise: () => dispatch({ type: "enabled", enabled: false }) },
  )
  onCleanup(() => dispatch({ type: "disposed" }))

  return (
    <section class="flex flex-col gap-3 pb-4" data-focus-scope>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h3 class="text-12-regular text-text-weak">{ctx.t("visitors.title")}</h3>
        <div class="flex gap-2">
          <ui.Button
            variant="ghost"
            disabled={view().disabled || view().busy}
            onClick={() => dispatch({ type: "refresh" })}
          >
            {ctx.t("visitors.refresh")}
          </ui.Button>
          <ui.Button disabled={props.inviteDisabled} onClick={() => props.invite()}>
            {ctx.t("visitors.invite")}
          </ui.Button>
        </div>
      </div>
      <Show when={view().disabled}>
        <p>{ctx.t("visitors.disabled")}</p>
      </Show>
      <Show when={view().busy}>
        <p role="status">{ctx.t("visitors.loading")}</p>
      </Show>
      <Show when={view().error}>
        <div class="flex items-center gap-2">
          <p class="text-text-danger-base" role="alert">
            {ctx.t(view().error === "load" ? "visitors.loadError" : "visitors.revokeError")}
          </p>
          <ui.Button variant="ghost" onClick={() => dispatch({ type: view().error === "load" ? "refresh" : "revoke" })}>
            {ctx.t("retry")}
          </ui.Button>
        </div>
      </Show>
      <Show when={!view().disabled && !view().busy && !view().error && view().visitors.length === 0}>
        <p>{ctx.t("visitors.empty")}</p>
      </Show>
      <For each={view().visitors}>
        {(visitor) => (
          <div class="flex min-h-12 flex-wrap items-center gap-2 border-b border-border-weak-base">
            <span class="min-w-0 flex-1">{visitor.name || visitor.id.slice(0, 8)}</span>
            <Show
              when={view().confirming === visitor.id}
              fallback={
                <ui.Button
                  variant="ghost"
                  disabled={view().busy || view().confirming !== undefined}
                  onClick={() => dispatch({ type: "confirm", id: visitor.id })}
                >
                  {ctx.t("visitors.revoke")}
                </ui.Button>
              }
            >
              <span>{ctx.t("visitors.confirm")}</span>
              <ui.Button variant="ghost" onClick={() => dispatch({ type: "cancel" })}>
                {ctx.t("visitors.cancel")}
              </ui.Button>
              <ui.Button variant="ghost" onClick={() => dispatch({ type: "revoke" })}>
                {ctx.t("visitors.revoke")}
              </ui.Button>
            </Show>
          </div>
        )}
      </For>
    </section>
  )
}
