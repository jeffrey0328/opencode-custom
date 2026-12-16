export type VisibilityKey = { providerID: string; modelID: string; credentialID?: string }

type Work = { key: VisibilityKey; attempt: number }

export type VisibilityState =
  | { type: "idle"; next: number }
  | { type: "saving"; next: number; active: Work; pending: VisibilityKey[] }
  | { type: "disposed" }

export type VisibilityEvent =
  | { type: "hide"; key: VisibilityKey }
  | { type: "finished"; attempt: number }
  | { type: "disposed" }

const equal = (a: VisibilityKey, b: VisibilityKey) =>
  a.providerID === b.providerID && a.modelID === b.modelID && a.credentialID === b.credentialID

export function transitionVisibility(state: VisibilityState, event: VisibilityEvent): VisibilityState {
  if (event.type === "disposed") return { type: "disposed" }

  if (state.type === "disposed") return state

  if (event.type === "hide") {
    if (state.type === "idle") {
      return { type: "saving", next: state.next + 1, active: { key: event.key, attempt: state.next }, pending: [] }
    }

    if (equal(state.active.key, event.key) || state.pending.some((key) => equal(key, event.key))) return state

    return { ...state, pending: [...state.pending, event.key] }
  }

  if (state.type !== "saving" || state.active.attempt !== event.attempt) return state
  const [key, ...pending] = state.pending

  if (!key) return { type: "idle", next: state.next }

  return { type: "saving", next: state.next + 1, active: { key, attempt: state.next }, pending }
}

export function visibilityPending(state: VisibilityState, key: VisibilityKey) {
  return state.type === "saving" && (equal(state.active.key, key) || state.pending.some((item) => equal(item, key)))
}
