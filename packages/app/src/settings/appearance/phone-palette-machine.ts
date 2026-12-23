// Which colour row is open; the phone and the desktop each name their rows.
type Key = string

type State = { type: "closed" } | { type: "open"; key: Key } | { type: "preview"; key: Key; color: string }

type Event = { type: "toggle"; key: Key } | { type: "preview"; color: string } | { type: "finish" } | { type: "close" }

export const closed: State = Object.freeze({ type: "closed" })

export function transition(state: State, event: Event): State {
  if (event.type === "close") return closed

  if (event.type === "toggle") {
    if (state.type !== "closed" && state.key === event.key) return closed

    return { type: "open", key: event.key }
  }

  if (state.type === "closed") return state

  if (event.type === "finish") return state.type === "preview" ? { type: "open", key: state.key } : state

  if (state.type === "preview" && state.color === event.color) return state

  return { type: "preview", key: state.key, color: event.color }
}

export function active(state: State) {
  return state.type === "closed" ? undefined : state.key
}

export function preview(state: State) {
  return state.type === "preview" ? state.color : undefined
}
