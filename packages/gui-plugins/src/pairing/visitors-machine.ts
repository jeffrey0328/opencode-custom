export type Visitor = { readonly id: string; readonly name?: string; readonly kind?: string }

type Data = { readonly issued: number; readonly visitors: readonly Visitor[] }

export type VisitorsState = Data &
  (
    | { readonly status: "disabled" | "ready" | "disposed" }
    | { readonly status: "loading"; readonly attempt: number }
    | { readonly status: "confirming"; readonly id: string }
    | { readonly status: "revoking"; readonly id: string; readonly attempt: number }
    | { readonly status: "failed"; readonly operation: "load" | "revoke"; readonly id?: string }
  )

export type VisitorsEvent =
  | { readonly type: "enabled"; readonly enabled: boolean }
  | { readonly type: "refresh" }
  | { readonly type: "loaded"; readonly attempt: number; readonly visitors: readonly Visitor[] }
  | { readonly type: "load.failed"; readonly attempt: number }
  | { readonly type: "confirm"; readonly id: string }
  | { readonly type: "cancel" }
  | { readonly type: "revoke" }
  | { readonly type: "revoked"; readonly attempt: number }
  | { readonly type: "revoke.failed"; readonly attempt: number }
  | { readonly type: "disposed" }

export type VisitorsEffect =
  | { readonly type: "load"; readonly attempt: number }
  | { readonly type: "revoke"; readonly attempt: number; readonly id: string }
  | { readonly type: "abort"; readonly attempt: number }

export function createVisitorsState(): VisitorsState {
  return { status: "disabled", issued: 0, visitors: [] }
}

type VisitorsTransition = {
  state: VisitorsState
  effects: readonly VisitorsEffect[]
}

export function transitionVisitors(state: VisitorsState, event: VisitorsEvent): VisitorsTransition {
  if (state.status === "disposed") return { state, effects: [] }

  const abort: VisitorsEffect[] =
    state.status === "loading" || state.status === "revoking" ? [{ type: "abort", attempt: state.attempt }] : []

  if (event.type === "disposed" || (event.type === "enabled" && !event.enabled))
    return {
      state: { status: event.type === "disposed" ? "disposed" : "disabled", issued: state.issued, visitors: [] },
      effects: abort,
    }

  if (
    (event.type === "enabled" && event.enabled && state.status === "disabled") ||
    (event.type === "refresh" && (state.status === "ready" || state.status === "failed"))
  ) {
    const attempt = state.issued + 1

    return { state: { ...state, status: "loading", issued: attempt, attempt }, effects: [{ type: "load", attempt }] }
  }

  if (
    (event.type === "loaded" || event.type === "load.failed") &&
    state.status === "loading" &&
    state.attempt === event.attempt
  )
    return {
      state:
        event.type === "loaded"
          ? { status: "ready", issued: state.issued, visitors: event.visitors }
          : { status: "failed", issued: state.issued, visitors: state.visitors, operation: "load" },
      effects: abort,
    }

  if (
    event.type === "confirm" &&
    (state.status === "ready" || state.status === "failed") &&
    state.visitors.some((item) => item.id === event.id)
  )
    return {
      state: { status: "confirming", issued: state.issued, visitors: state.visitors, id: event.id },
      effects: [],
    }

  if (event.type === "cancel" && state.status === "confirming")
    return { state: { status: "ready", issued: state.issued, visitors: state.visitors }, effects: [] }

  if (
    event.type === "revoke" &&
    (state.status === "confirming" || (state.status === "failed" && state.operation === "revoke" && state.id))
  ) {
    const id = state.id

    if (!id) return { state, effects: [] }

    const attempt = state.issued + 1

    return {
      state: { status: "revoking", issued: attempt, attempt, visitors: state.visitors, id },
      effects: [{ type: "revoke", attempt, id }],
    }
  }

  if (
    (event.type === "revoked" || event.type === "revoke.failed") &&
    state.status === "revoking" &&
    state.attempt === event.attempt
  )
    return {
      state:
        event.type === "revoked"
          ? { status: "ready", issued: state.issued, visitors: state.visitors.filter((item) => item.id !== state.id) }
          : { status: "failed", issued: state.issued, visitors: state.visitors, operation: "revoke", id: state.id },
      effects: abort,
    }

  return { state, effects: [] }
}

export function viewVisitors(state: VisitorsState) {
  return {
    visitors: state.visitors,
    disabled: state.status === "disabled" || state.status === "disposed",
    busy: state.status === "loading" || state.status === "revoking",
    confirming: state.status === "confirming" ? state.id : undefined,
    error: state.status === "failed" ? state.operation : undefined,
  }
}
