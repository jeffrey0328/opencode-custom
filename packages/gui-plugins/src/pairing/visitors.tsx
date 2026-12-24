import { createMemo, createSignal, For, onCleanup, Show, untrack } from "solid-js"
import { Button } from "@opencode/ui/button"
import { createKeyed, usePlugin, type IpcClient } from "@opencode/plugin/gui"
import type { Pairing } from "./contract"
import type definition from "./index"
import { createDispatch } from "./dispatch"
import VisitorRename from "./visitor-rename"
import { nextNames, visitorLabel, type Visitor } from "./visitor-names"
import {
  createVisitorsState,
  transitionVisitors,
  viewVisitors,
  type VisitorsEffect,
  type VisitorsEvent,
} from "./visitors-machine"

/** The phone list, or the computers list that the desktop's servers page shows. */
export type PairingView = "phone" | "computers"

export function Visitors(props: {
  client: IpcClient<typeof Pairing.spec>
  view: PairingView
  enabled: boolean
  invite: () => void
  inviteDisabled: boolean
}) {
  const ctx = usePlugin<typeof definition>()
  const ui = ctx.ui
  const [state, setState] = createSignal(createVisitorsState())
  const view = createMemo(() => viewVisitors(state()))

  const shown = createMemo(() =>
    view().visitors.filter((visitor) => (visitor.kind === "desktop") === (props.view === "computers")),
  )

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
      void props.client.revokeVisitor(effect.id, { signal }).then(() => {
        // A removed device takes its name from this computer with it.
        ctx.stores.visitorNames.set({ names: nextNames(ctx.stores.visitorNames.value.names, effect.id, undefined) })
        dispatch({ type: "revoked", attempt })
      }, fail)
    },
    failed: (effect: VisitorsEffect): VisitorsEvent | undefined => {
      if (effect.type === "abort") return

      return {
        type: effect.type === "load" ? ("load.failed" as const) : ("revoke.failed" as const),
        attempt: effect.attempt,
      }
    },
  })

  const rename = (visitor: Visitor) => {
    const dialog = ctx.dialogs.open(() => (
      <VisitorRename
        id={visitor.id}
        deviceName={visitor.name}
        store={ctx.stores.visitorNames}
        close={() => dialog.close()}
      />
    ))
  }

  // Remote access controls whether the external authorization list can be requested.
  createKeyed(
    () => props.enabled,
    () => dispatch({ type: "enabled", enabled: true }),
    { otherwise: () => dispatch({ type: "enabled", enabled: false }) },
  )
  onCleanup(() => dispatch({ type: "disposed" }))

  return (
    <section class="settings-section" data-focus-scope>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h3 class="settings-section-title">
          {ctx.t(props.view === "computers" ? "visitors.computers.title" : "visitors.phones.title")}
        </h3>
        <div class="flex gap-2">
          <Button
            variant="ghost-muted"
            disabled={view().disabled || view().busy}
            onClick={() => dispatch({ type: "refresh" })}
          >
            {ctx.t("visitors.refresh")}
          </Button>
          <Show when={props.view === "computers"}>
            <Button variant="outline" disabled={props.inviteDisabled} onClick={() => props.invite()}>
              {ctx.t("visitors.invite")}
            </Button>
          </Show>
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
          <Button variant="ghost" onClick={() => dispatch({ type: view().error === "load" ? "refresh" : "revoke" })}>
            {ctx.t("retry")}
          </Button>
        </div>
      </Show>
      <Show when={!view().disabled && !view().busy && !view().error && shown().length === 0}>
        <p>{ctx.t(props.view === "computers" ? "visitors.computers.empty" : "visitors.phones.empty")}</p>
      </Show>
      <For each={shown()}>
        {(visitor) => (
          <div data-component="settings-row">
            <ui.Icon name="phone-laptop" size="large" class="shrink-0 text-v2-icon-icon-muted" />
            <div data-slot="settings-row-copy">
              <span data-slot="settings-row-title" class="truncate">
                {visitorLabel(visitor, ctx.stores.visitorNames.value.names)}
              </span>
            </div>
            <div data-slot="settings-row-control">
              <Show
                when={view().confirming === visitor.id}
                fallback={
                  <>
                    <Button variant="ghost" disabled={view().busy} onClick={() => rename(visitor)}>
                      {ctx.t("visitors.rename")}
                    </Button>
                    <Button
                      variant="ghost-danger"
                      disabled={view().busy || view().confirming !== undefined}
                      onClick={() => dispatch({ type: "confirm", id: visitor.id })}
                    >
                      {ctx.t("visitors.revoke")}
                    </Button>
                  </>
                }
              >
                <span>{ctx.t("visitors.confirm")}</span>
                <Button variant="ghost" onClick={() => dispatch({ type: "cancel" })}>
                  {ctx.t("visitors.cancel")}
                </Button>
                <Button variant="ghost" onClick={() => dispatch({ type: "revoke" })}>
                  {ctx.t("visitors.revoke")}
                </Button>
              </Show>
            </div>
          </div>
        )}
      </For>
    </section>
  )
}
