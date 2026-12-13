export type ArchiveState =
  | { status: "idle"; attempt: number }
  | { status: "running"; attempt: number }
  | { status: "disposed"; attempt: number }

export type ArchiveEvent = { type: "start" } | { type: "finished"; attempt: number } | { type: "disposed" }

export function transitionArchive(state: ArchiveState, event: ArchiveEvent): ArchiveState {
  if (event.type === "disposed") return { status: "disposed", attempt: state.attempt }

  if (event.type === "start" && state.status === "idle") return { status: "running", attempt: state.attempt + 1 }

  if (event.type === "finished" && state.status === "running" && event.attempt === state.attempt) {
    return { status: "idle", attempt: state.attempt }
  }

  return state
}
