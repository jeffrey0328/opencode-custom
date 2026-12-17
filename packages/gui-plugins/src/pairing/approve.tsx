import { Button } from "@opencode/ui/button"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitleGroup } from "@opencode/ui/dialog"
import { usePlugin, type IpcClient } from "@opencode/plugin/gui"
import { createMemo, createSignal, onCleanup, onMount, Show, untrack } from "solid-js"
import type { Pairing } from "./contract"
import {
  createApproveState,
  transitionApprove,
  viewApprove,
  type ApproveEffect,
  type ApproveEvent,
} from "./approve-machine"
import type definition from "./index"

/**
 * The confirmation for one pairing request: the visitor's identity, the bounded countdown, and the two decisions.
 * Dismissing it without deciding refuses the request, so the phone never waits on a dialog nobody answered.
 */
export default function PairApprove(props: {
  request: { readonly id: string; readonly name?: string; readonly kind?: string; readonly expiresIn: number }
  client: IpcClient<typeof Pairing.spec>
  close: () => void
}) {
  const ctx = usePlugin<typeof definition>()
  const [state, setState] = createSignal(createApproveState(props.request, Date.now()))
  // The countdown is the only clock here; a window that slept re-reads the real remaining time on its next tick.
  const [now, setNow] = createSignal(Date.now())
  const view = createMemo(() => viewApprove(state(), now()))
  // The approval window: the hub ends the request on its side, this bound ends the dialog on ours.
  let deadline: ReturnType<typeof setTimeout> | undefined

  const dispatch = (event: ApproveEvent) => {
    const previous = untrack(state)
    const next = transitionApprove(previous, event)

    if (next.state !== previous) setState(next.state)
    next.effects.forEach(run)
  }

  const run = (effect: ApproveEffect) => {
    if (effect.type === "close") return props.close()

    const decision =
      effect.type === "send-approve"
        ? props.client.approvePairing({ id: effect.id })
        : props.client.rejectPairing({ id: effect.id })

    void decision.then(
      (outcome) => dispatch({ type: "decided", outcome }),
      () => dispatch({ type: "decide.failed" }),
    )
  }

  // The hub can end the request while it waits: its approval window ran out or the connection dropped.
  props.client.on("pairEnded", (ended) => {
    if (ended.id === props.request.id) dispatch({ type: "ended", outcome: ended.outcome })
  })

  onMount(() => {
    deadline = setTimeout(() => dispatch({ type: "expired" }), props.request.expiresIn * 1000)
  })

  const clock = setInterval(() => setNow(Date.now()), 1000)

  onCleanup(() => {
    clearInterval(clock)
    clearTimeout(deadline)
    const current = untrack(state)

    if (current.status === "asking" || current.status === "sending")
      void props.client.rejectPairing({ id: props.request.id }).catch(() => undefined)
    dispatch({ type: "disposed" })
  })

  return (
    <Show when={view().open}>
      <Dialog fit preventBackdropDismiss>
        <DialogHeader hideClose>
          <DialogTitleGroup title={ctx.t("approve.title")} description={ctx.t("approve.description")} />
        </DialogHeader>
        <DialogBody class="flex flex-col gap-3 px-4 pb-4">
          <div class="flex flex-col items-center gap-1 rounded-[6px] bg-v2-background-bg-layer-01 p-4 text-center">
            <b class="text-[13px] font-[530] leading-[var(--line-height-compact)] text-v2-text-text-base">
              {view().name ?? ctx.t("approve.unknown")}
            </b>
            <span
              class="text-12-regular leading-[var(--line-height-compact)] tabular-nums text-v2-text-text-muted"
              role="timer"
              aria-live="off"
            >
              {ctx.t("expires", { time: countdown(view().secondsLeft) })}
            </span>
          </div>
          <Show when={view().failed}>
            <p class="text-text-danger-base" role="alert">
              {ctx.t("approve.failed")}
            </p>
          </Show>
        </DialogBody>
        <DialogFooter>
          {/* The safe choice takes focus: Enter refuses unless the user moves to Approve. */}
          <Button variant="ghost" autofocus disabled={view().busy} onClick={() => dispatch({ type: "reject" })}>
            {ctx.t("approve.reject")}
          </Button>
          <Button disabled={view().busy} onClick={() => dispatch({ type: "approve" })}>
            {ctx.t("approve.approve")}
          </Button>
        </DialogFooter>
      </Dialog>
    </Show>
  )
}

function countdown(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
}