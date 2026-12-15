import { describe, expect, test } from "bun:test"
import {
  createEntryState,
  ENTRY_TIMEOUT_MS,
  transitionEntry,
  type EntryEffect,
  type EntryEvent,
  type EntryState,
} from "./entry-machine"

const load: EntryEffect = { type: "load-graph" }

const start = createEntryState()

const timer: EntryEffect = { type: "start-timer", timeoutMs: ENTRY_TIMEOUT_MS }

const cancel: EntryEffect = { type: "cancel-timer" }

// Folds events through the machine and keeps the effects of each step.
function replay(events: readonly EntryEvent[], from: EntryState = start.state) {
  return events.reduce<{ state: EntryState; effects: (readonly EntryEffect[])[] }>(
    (result, event) => {
      const next = transitionEntry(result.state, event)

      return { state: next.state, effects: [...result.effects, next.effects] }
    },
    { state: from, effects: [] },
  )
}

// The reason the window reports, or undefined when it has none.
function failureOf(state: EntryState) {
  return state.status === "failed" ? state.error : undefined
}

describe("desktop entry", () => {
  test("paints the splash and then loads the application graph", () => {
    expect(start.state.status).toBe("loading")
    expect(start.effects).toEqual([load, timer])
  })

  test("reports the application graph that never arrives instead of keeping only the splash", () => {
    // A graph that never settles used to leave the window on the splash, or on its own background, forever with no
    // error anywhere: the entry had a timer only for the startup machine, which starts after the graph loads.
    const result = replay([{ type: "graph.timed-out" }])

    expect(result.state.status).toBe("failed")
    expect(failureOf(result.state)).toBeInstanceOf(Error)
    expect(result.effects).toEqual([[cancel]])
  })

  test("reports a graph that throws while it evaluates", () => {
    const error = new Error("Cannot access 'Provider' before initialization")
    const result = replay([{ type: "graph.failed", error }])

    expect(result.state.status).toBe("failed")
    expect(failureOf(result.state)).toBe(error)
    expect(result.effects).toEqual([[cancel]])
  })

  test("stops its timer once the graph is up", () => {
    const result = replay([{ type: "graph.loaded" }])

    expect(result.state.status).toBe("ready")
    expect(failureOf(result.state)).toBeUndefined()
    expect(result.effects).toEqual([[cancel]])
  })

  test("ignores a load result after the stage settled", () => {
    const ready = replay([{ type: "graph.loaded" }]).state
    const failed = replay([{ type: "graph.timed-out" }]).state

    expect(transitionEntry(ready, { type: "graph.timed-out" })).toEqual({ state: ready, effects: [] })
    expect(transitionEntry(failed, { type: "graph.loaded" })).toEqual({ state: failed, effects: [] })
  })
})
