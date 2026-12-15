import { createSignal } from "solid-js"
import {
  transitionVisibility,
  visibilityPending,
  type VisibilityEvent,
  type VisibilityKey,
  type VisibilityState,
} from "./visibility-machine"

// The write queue deliberately outlives its view: closing a model dialog or its route must not drop queued hides.
export function createVisibilityQueue(input: {
  write: (key: VisibilityKey) => Promise<void>
  sync: () => Promise<void>
  error: () => void
}) {
  const [state, setState] = createSignal<VisibilityState>({ type: "idle", next: 1 })

  function dispatch(event: VisibilityEvent) {
    const previous = state()
    const next = transitionVisibility(previous, event)

    if (next === previous) return
    setState(next)

    if (next.type !== "saving" || (previous.type === "saving" && previous.active.attempt === next.active.attempt))
      return
    const active = next.active
    void (async () => {
      try {
        await input.write(active.key)
        await input.sync()
      } catch {
        input.error()
      } finally {
        dispatch({ type: "finished", attempt: active.attempt })
      }
    })()
  }

  return {
    hide: (key: VisibilityKey) => dispatch({ type: "hide", key }),
    pending: (key: VisibilityKey) => visibilityPending(state(), key),
  }
}
