export type JoinState =
  | { type: "idle"; link: string; attempt: number; error?: "failed" | "timeout" }
  | { type: "joining"; link: string; attempt: number }
  | { type: "disposed" }

export type JoinEvent =
  | { type: "edit"; link: string }
  | { type: "submit" }
  | { type: "succeeded"; attempt: number }
  | { type: "failed" | "timeout"; attempt: number }
  | { type: "disposed" }

export type JoinEffect =
  | { type: "join"; link: string; attempt: number }
  | { type: "abort"; attempt: number }
  | { type: "close" }

export const createJoinState = (): JoinState => ({ type: "idle", link: "", attempt: 0 })

type JoinTransition = { state: JoinState; effects: JoinEffect[] }

export function transitionJoin(state: JoinState, event: JoinEvent): JoinTransition {
  if (event.type === "disposed") {
    if (state.type === "disposed") return { state, effects: [] }

    return {
      state: { type: "disposed" },
      effects: state.type === "joining" ? [{ type: "abort", attempt: state.attempt }] : [],
    }
  }

  if (state.type === "disposed") return { state, effects: [] }

  if (event.type === "edit" && state.type === "idle")
    return { state: { ...state, link: event.link, error: undefined }, effects: [] }

  if (event.type === "submit" && state.type === "idle" && state.link.trim()) {
    const attempt = state.attempt + 1

    return {
      state: { type: "joining", link: state.link, attempt },
      effects: [{ type: "join", link: state.link.trim(), attempt }],
    }
  }

  if (
    state.type === "joining" &&
    (event.type === "succeeded" || event.type === "failed" || event.type === "timeout") &&
    event.attempt === state.attempt
  ) {
    const abort: JoinEffect = { type: "abort", attempt: state.attempt }

    if (event.type === "succeeded") return { state: { type: "disposed" }, effects: [abort, { type: "close" }] }

    return { state: { type: "idle", link: state.link, attempt: state.attempt, error: event.type }, effects: [abort] }
  }

  return { state, effects: [] }
}

export function viewJoin(state: JoinState) {
  return {
    link: state.type === "disposed" ? "" : state.link,
    busy: state.type === "joining",
    disabled: state.type !== "idle" || !state.link.trim(),
    error: state.type === "idle" ? state.error : undefined,
  }
}
