import { expect, test } from "bun:test"
import { transitionVisibility, visibilityPending, type VisibilityState } from "./visibility-machine"

test("serializes and deduplicates consecutive hides and ignores stale completions", () => {
  const a = { providerID: "p", modelID: "a" }
  const b = { providerID: "p", modelID: "b" }
  const start: VisibilityState = { type: "idle", next: 1 }
  const first = transitionVisibility(start, { type: "hide", key: a })
  const queued = transitionVisibility(first, { type: "hide", key: b })

  expect(transitionVisibility(queued, { type: "hide", key: a })).toBe(queued)
  expect(visibilityPending(queued, b)).toBe(true)
  const second = transitionVisibility(queued, { type: "finished", attempt: 1 })
  expect(second).toEqual({ type: "saving", next: 3, active: { key: b, attempt: 2 }, pending: [] })
  expect(transitionVisibility(second, { type: "finished", attempt: 1 })).toBe(second)
  expect(transitionVisibility(second, { type: "finished", attempt: 2 })).toEqual({ type: "idle", next: 3 })
  const disposed = transitionVisibility(second, { type: "disposed" })
  expect(transitionVisibility(disposed, { type: "finished", attempt: 2 })).toBe(disposed)
})
