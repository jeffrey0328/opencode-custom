export type WorkspaceState =
  | { type: "conversation" }
  | { type: "independent"; key: string; previousOpen: boolean; previousKey?: string }

export type WorkspaceEvent =
  | { type: "open"; key: string; previousOpen: boolean; previousKey?: string }
  | { type: "back" }
  | { type: "close"; key: string }
  | { type: "project.changed" }

/** Pick only from the current region's open entries, preferring its current and remembered selections. */
export function selectWorkspaceEntry<T extends { key: string }>(
  entries: readonly T[],
  active: string | undefined,
  previous: string | undefined,
  panes: readonly (string | undefined)[],
) {
  return (
    entries.find((entry) => entry.key === active) ??
    entries.find((entry) => entry.key === previous) ??
    entries.find((entry) => panes.includes(entry.key)) ??
    entries[0]
  )
}

export function transitionWorkspace(state: WorkspaceState, event: WorkspaceEvent): WorkspaceState {
  if (event.type === "open") {
    if (state.type === "independent" && state.key === event.key) return state

    return {
      type: "independent",
      key: event.key,
      previousOpen: state.type === "independent" ? state.previousOpen : event.previousOpen,
      previousKey: state.type === "independent" ? state.previousKey : event.previousKey,
    }
  }

  if (event.type === "close" && (state.type !== "independent" || state.key !== event.key)) return state

  if (state.type === "conversation") return state

  return { type: "conversation" }
}
