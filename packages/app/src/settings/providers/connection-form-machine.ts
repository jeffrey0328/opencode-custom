export type ConnectionSetupState =
  | { status: "loading" }
  | { status: "ready"; before: readonly string[] }
  | { status: "identifying"; before: readonly string[] }
  | { status: "saving"; before: readonly string[]; credentialID: string }
  | { status: "failed"; stage: "loading"; before: readonly string[]; error: unknown }
  | { status: "failed"; stage: "identifying"; before: readonly string[]; error: unknown }
  | { status: "failed"; stage: "saving"; before: readonly string[]; credentialID: string; error: unknown }
  | { status: "done" }
  | { status: "disposed" }

export type ConnectionSetupEvent =
  | { type: "loaded"; before: readonly string[] }
  | { type: "connected" }
  | { type: "identified"; credentialID: string }
  | { type: "saved" }
  | { type: "failed"; error: unknown }
  | { type: "retry" }
  | { type: "disposed" }

export function transitionConnectionSetup(
  state: ConnectionSetupState,
  event: ConnectionSetupEvent,
): ConnectionSetupState {
  if (event.type === "disposed") return { status: "disposed" }

  if (state.status === "loading" && event.type === "loaded") return { status: "ready", before: event.before }

  if (state.status === "ready" && event.type === "connected") return { status: "identifying", before: state.before }

  if (state.status === "identifying" && event.type === "identified")
    return { status: "saving", before: state.before, credentialID: event.credentialID }

  if (state.status === "saving" && event.type === "saved") return { status: "done" }

  if (event.type === "failed") {
    if (state.status === "loading") return { status: "failed", stage: "loading", before: [], error: event.error }

    if (state.status === "identifying")
      return { status: "failed", stage: "identifying", before: state.before, error: event.error }

    if (state.status === "saving")
      return {
        status: "failed",
        stage: "saving",
        before: state.before,
        credentialID: state.credentialID,
        error: event.error,
      }
  }

  if (state.status === "failed" && event.type === "retry") {
    if (state.stage === "loading") return { status: "loading" }

    if (state.stage === "identifying") return { status: "identifying", before: state.before }

    return { status: "saving", before: state.before, credentialID: state.credentialID }
  }

  return state
}
