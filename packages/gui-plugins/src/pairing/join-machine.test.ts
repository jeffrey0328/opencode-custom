import { describe, expect, test } from "bun:test"
import { createJoinState, transitionJoin, viewJoin } from "./join-machine"

describe("join", () => {
  test("claims once, ignores stale results, and closes on success", () => {
    const idle = transitionJoin(createJoinState(), { type: "edit", link: "  invitation  " }).state
    const start = transitionJoin(idle, { type: "submit" })
    expect(start.effects).toEqual([{ type: "join", link: "invitation", attempt: 1 }])
    expect(transitionJoin(start.state, { type: "submit" }).state).toBe(start.state)
    expect(transitionJoin(start.state, { type: "succeeded", attempt: 0 }).state).toBe(start.state)
    expect(transitionJoin(start.state, { type: "succeeded", attempt: 1 }).effects).toEqual([
      { type: "abort", attempt: 1 },
      { type: "close" },
    ])
  })

  test("failure and timeout permit retry and late completions cannot close", () => {
    const idle = transitionJoin(createJoinState(), { type: "edit", link: "invitation" }).state
    const first = transitionJoin(idle, { type: "submit" }).state
    const failed = transitionJoin(first, { type: "failed", attempt: 1 })
    expect(viewJoin(failed.state).error).toBe("failed")
    expect(failed.effects).toEqual([{ type: "abort", attempt: 1 }])
    const second = transitionJoin(failed.state, { type: "submit" }).state
    expect(transitionJoin(second, { type: "succeeded", attempt: 1 }).state).toBe(second)
    const timed = transitionJoin(second, { type: "timeout", attempt: 2 })
    expect(viewJoin(timed.state).error).toBe("timeout")
    expect(timed.effects).toEqual([{ type: "abort", attempt: 2 }])
    expect(transitionJoin(timed.state, { type: "succeeded", attempt: 2 }).state).toBe(timed.state)
  })

  test("empty input does not submit and disposal cancels active work", () => {
    const empty = createJoinState()
    expect(transitionJoin(empty, { type: "submit" }).state).toBe(empty)
    const ready = transitionJoin(empty, { type: "edit", link: "invitation" }).state
    const active = transitionJoin(ready, { type: "submit" }).state
    const disposed = transitionJoin(active, { type: "disposed" })
    expect(disposed.effects).toEqual([{ type: "abort", attempt: 1 }])
    expect(transitionJoin(disposed.state, { type: "succeeded", attempt: 1 }).state).toBe(disposed.state)
  })
})
