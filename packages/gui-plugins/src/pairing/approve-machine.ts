import type { PairOutcome } from "./contract"

/** One pairing request the hub holds for this computer's decision. */
export type ApproveRequest = {
  readonly id: string
  readonly name?: string
  readonly kind?: string
  /** Seconds the hub keeps the request pending; the driver's window timer mirrors it. */
  readonly expiresIn: number
}

/**
 * The pairing confirmation dialog for one request: it asks, sends the decided answer, and ends when the decision
 * settles, the hub ends the request, or its approval window runs out. Exactly one variant owns the dialog's body;
 * the driver owns the window timer and dispatches `expired` when it ends.
 */
export type ApproveState =
  /** The request is on screen; `failed` marks a decision the relay never answered, so the buttons work again. */
  | {
      readonly status: "asking"
      readonly request: ApproveRequest
      readonly expiresAt: number
      readonly failed?: boolean
    }
  /** The decision is on its way to the hub; the driver's window still runs, so a hung relay ends the dialog. */
  | { readonly status: "sending"; readonly request: ApproveRequest; readonly expiresAt: number }
  /** The request ended; the driver closes the dialog. */
  | { readonly status: "ended"; readonly outcome: PairOutcome }
  | { readonly status: "disposed" }

export type ApproveEvent =
  /** The user chose to approve the request. */
  | { readonly type: "approve" }
  /** The user chose to refuse the request. */
  | { readonly type: "reject" }
  /** The decision call answered with how the hub settled the request. */
  | { readonly type: "decided"; readonly outcome: PairOutcome }
  /** The hub ended the request without this dialog deciding it: its window ran out or the device dropped. */
  | { readonly type: "ended"; readonly outcome: PairOutcome }
  /** The decision call failed; the request may still be pending, so the dialog asks again. */
  | { readonly type: "decide.failed" }
  /** The driver's window timer ended: the approval window ran out while the dialog was open. */
  | { readonly type: "expired" }
  | { readonly type: "disposed" }

export type ApproveEffect =
  | { readonly type: "send-approve"; readonly id: string }
  | { readonly type: "send-reject"; readonly id: string }
  | { readonly type: "close" }

export type ApproveTransition = { readonly state: ApproveState; readonly effects: readonly ApproveEffect[] }

export function createApproveState(request: ApproveRequest, now: number): ApproveState {
  return { status: "asking", request, expiresAt: now + request.expiresIn * 1000 }
}

export function transitionApprove(state: ApproveState, event: ApproveEvent): ApproveTransition {
  if (state.status === "disposed" || state.status === "ended") return { state, effects: [] }

  if (event.type === "disposed") return { state: { status: "disposed" }, effects: [] }

  if (event.type === "approve" || event.type === "reject") {
    if (state.status !== "asking") return { state, effects: [] }

    const send: ApproveEffect =
      event.type === "approve"
        ? { type: "send-approve", id: state.request.id }
        : { type: "send-reject", id: state.request.id }

    return { state: { status: "sending", request: state.request, expiresAt: state.expiresAt }, effects: [send] }
  }

  if (event.type === "decided" || event.type === "ended" || event.type === "expired") {
    const outcome: PairOutcome = event.type === "expired" ? "expired" : event.outcome

    return { state: { status: "ended", outcome }, effects: [{ type: "close" }] }
  }

  if (event.type === "decide.failed") {
    if (state.status !== "sending") return { state, effects: [] }

    return { state: { ...state, status: "asking", failed: true }, effects: [] }
  }

  return { state, effects: [] }
}

/** What the dialog shows: the request's identity, whether a decision is in flight, and the bounded countdown. */
export function viewApprove(state: ApproveState, now: number) {
  const open = state.status === "asking" || state.status === "sending"

  return {
    open,
    busy: state.status === "sending",
    failed: state.status === "asking" && state.failed === true,
    name: open ? state.request.name : undefined,
    secondsLeft: open ? Math.max(0, Math.ceil((state.expiresAt - now) / 1000)) : 0,
  }
}