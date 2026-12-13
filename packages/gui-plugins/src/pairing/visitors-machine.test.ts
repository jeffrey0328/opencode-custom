import { describe, expect, test } from "bun:test"
import { createVisitorsState, transitionVisitors, viewVisitors } from "./visitors-machine"

describe("visitors", () => {
  test("loads on enable, ignores stale answers after disable, and reloads when enabled again", () => {
    const initial = createVisitorsState()
    expect(transitionVisitors(initial, { type: "refresh" }).state).toBe(initial)
    const loading = transitionVisitors(initial, { type: "enabled", enabled: true })
    expect(loading.effects).toEqual([{ type: "load", attempt: 1 }])
    const off = transitionVisitors(loading.state, { type: "enabled", enabled: false })
    expect(off.effects).toEqual([{ type: "abort", attempt: 1 }])
    const again = transitionVisitors(off.state, { type: "enabled", enabled: true }).state
    expect(transitionVisitors(again, { type: "loaded", attempt: 1, visitors: [{ id: "old" }] }).state).toBe(again)
    expect(viewVisitors(again).busy).toBe(true)
  })

  test("confirms revocation, retains failures for retry, and removes on an authoritative response", () => {
    const loading = transitionVisitors(createVisitorsState(), { type: "enabled", enabled: true }).state

    const ready = transitionVisitors(loading, {
      type: "loaded",
      attempt: 1,
      visitors: [{ id: "one" }, { id: "two" }],
    }).state

    const confirming = transitionVisitors(ready, { type: "confirm", id: "one" }).state
    expect(transitionVisitors(confirming, { type: "cancel" }).state.status).toBe("ready")
    const revoking = transitionVisitors(confirming, { type: "revoke" })
    expect(revoking.effects).toEqual([{ type: "revoke", attempt: 2, id: "one" }])
    expect(transitionVisitors(revoking.state, { type: "refresh" }).state).toBe(revoking.state)
    const failed = transitionVisitors(revoking.state, { type: "revoke.failed", attempt: 2 }).state
    expect(viewVisitors(failed).visitors).toHaveLength(2)
    const retry = transitionVisitors(failed, { type: "revoke" }).state
    expect(transitionVisitors(retry, { type: "revoked", attempt: 2 }).state).toBe(retry)
    expect(viewVisitors(transitionVisitors(retry, { type: "revoked", attempt: 3 }).state).visitors).toEqual([
      { id: "two" },
    ])
  })

  test("a failed refresh preserves the last list, can retry, and disposal rejects late results", () => {
    const loading = transitionVisitors(createVisitorsState(), { type: "enabled", enabled: true }).state
    const ready = transitionVisitors(loading, { type: "loaded", attempt: 1, visitors: [{ id: "one" }] }).state
    const refresh = transitionVisitors(ready, { type: "refresh" }).state
    const failed = transitionVisitors(refresh, { type: "load.failed", attempt: 2 }).state
    expect(viewVisitors(failed).visitors).toEqual([{ id: "one" }])
    const retry = transitionVisitors(failed, { type: "refresh" }).state
    const disposed = transitionVisitors(retry, { type: "disposed" })
    expect(disposed.effects).toEqual([{ type: "abort", attempt: 3 }])
    expect(transitionVisitors(disposed.state, { type: "loaded", attempt: 3, visitors: [] }).state).toBe(disposed.state)
  })
})
