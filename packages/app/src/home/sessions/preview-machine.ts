/**
 * The list's preview line: the newest message of each conversation row. Rows request their newest page through one
 * queue, so a long list never fans its reads out at once.
 */

export const PREVIEW_CONCURRENCY = 4

export type PreviewState = {
  readonly status: "running" | "disposed"
  /** Rows waiting for a slot, in request order. */
  readonly queued: readonly string[]
  /** Rows whose newest page is being read. */
  readonly active: readonly string[]
  /** Rows whose newest page was read, whatever the outcome: a row is asked once. */
  readonly loaded: ReadonlySet<string>
}

export type PreviewEvent =
  | { readonly type: "requested"; readonly ids: readonly string[] }
  | { readonly type: "settled"; readonly id: string }
  | { readonly type: "disposed" }

export type PreviewEffect = { readonly type: "fetch"; readonly ids: readonly string[] }

export type PreviewTransition = { readonly state: PreviewState; readonly effects: readonly PreviewEffect[] }

export const INITIAL_PREVIEW_STATE: PreviewState = Object.freeze({
  status: "running",
  queued: Object.freeze([]),
  active: Object.freeze([]),
  loaded: new Set<string>(),
})

const NONE: readonly PreviewEffect[] = Object.freeze([])

export function transitionPreview(state: PreviewState, event: PreviewEvent): PreviewTransition {
  if (state.status === "disposed") return { state, effects: NONE }

  if (event.type === "disposed")
    return { state: { status: "disposed", queued: [], active: [], loaded: state.loaded }, effects: NONE }

  if (event.type === "requested") {
    const known = new Set([...state.queued, ...state.active, ...state.loaded])
    const added = event.ids.filter((id) => !known.has(id))

    if (added.length === 0) return { state, effects: NONE }

    return fill({ ...state, queued: [...state.queued, ...added] })
  }

  if (!state.active.includes(event.id)) return { state, effects: NONE }

  const loaded = new Set(state.loaded)

  loaded.add(event.id)

  return fill({
    status: "running",
    queued: state.queued.filter((id) => id !== event.id),
    active: state.active.filter((id) => id !== event.id),
    loaded,
  })
}

function fill(state: PreviewState): PreviewTransition {
  const slots = PREVIEW_CONCURRENCY - state.active.length

  if (slots <= 0 || state.queued.length === 0) return { state, effects: NONE }

  const ids = state.queued.slice(0, slots)

  return {
    state: { ...state, queued: state.queued.slice(ids.length), active: [...state.active, ...ids] },
    effects: [{ type: "fetch", ids }],
  }
}
