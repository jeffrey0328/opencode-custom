/**
 * The stage before the window's startup machine exists: loading the application graph itself. The entry chunk paints
 * the splash, so this stage decides what happens when the graph never arrives. A bundle that throws while it
 * evaluates, or one that never settles, must end in a visible failure rather than leaving the splash or the window's
 * own background up forever.
 */
export const ENTRY_TIMEOUT_MS = 30_000

export type EntryState =
  | { readonly status: "loading" }
  | { readonly status: "ready" }
  | { readonly status: "failed"; readonly error: unknown }

export type EntryEvent =
  | { readonly type: "graph.loaded" }
  | { readonly type: "graph.failed"; readonly error: unknown }
  | { readonly type: "graph.timed-out" }

export type EntryEffect =
  | { readonly type: "load-graph" }
  | { readonly type: "start-timer"; readonly timeoutMs: number }
  | { readonly type: "cancel-timer" }

export type EntryTransition = {
  readonly state: EntryState
  readonly effects: readonly EntryEffect[]
}

const READY: EntryState = Object.freeze({ status: "ready" })

export function createEntryState(): EntryTransition {
  return {
    state: { status: "loading" },
    effects: [{ type: "load-graph" }, { type: "start-timer", timeoutMs: ENTRY_TIMEOUT_MS }],
  }
}

export function transitionEntry(state: EntryState, event: EntryEvent): EntryTransition {
  // Only the load decides what happens next; a result that arrives after the graph is up has nothing to change.
  if (state.status !== "loading") return { state, effects: [] }

  if (event.type === "graph.loaded") return { state: READY, effects: [{ type: "cancel-timer" }] }

  const error = event.type === "graph.failed" ? event.error : new Error("The application did not load in time")

  return { state: { status: "failed", error }, effects: [{ type: "cancel-timer" }] }
}
