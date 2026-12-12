import { describe, expect, test } from "bun:test"
import { INITIAL_PREVIEW_STATE, PREVIEW_CONCURRENCY, transitionPreview } from "./preview-machine"

describe("preview queue", () => {
  test("fills every free slot in request order and keeps the rest queued", () => {
    const ids = ["a", "b", "c", "d", "e", "f"]
    const { state, effects } = transitionPreview(INITIAL_PREVIEW_STATE, { type: "requested", ids })

    expect(effects).toEqual([{ type: "fetch", ids: ids.slice(0, PREVIEW_CONCURRENCY) }])
    expect(state.active).toEqual(ids.slice(0, PREVIEW_CONCURRENCY))
    expect(state.queued).toEqual(ids.slice(PREVIEW_CONCURRENCY))
  })

  test("asks each row once, however often the list requests it", () => {
    const first = transitionPreview(INITIAL_PREVIEW_STATE, { type: "requested", ids: ["a"] }).state
    const again = transitionPreview(first, { type: "requested", ids: ["a", "b"] })

    expect(again.effects).toEqual([{ type: "fetch", ids: ["b"] }])
    expect(again.state.active).toEqual(["a", "b"])
  })

  test("a settled row frees its slot for the next queued row and is not asked again", () => {
    const ids = ["a", "b", "c", "d", "e"]
    const state = transitionPreview(INITIAL_PREVIEW_STATE, { type: "requested", ids }).state
    const settled = transitionPreview(state, { type: "settled", id: "a" })

    expect(settled.effects).toEqual([{ type: "fetch", ids: ["e"] }])
    expect(settled.state.loaded.has("a")).toBe(true)
    expect(transitionPreview(settled.state, { type: "requested", ids: ["a"] }).effects).toEqual([])
  })

  test("a late result for a row that is no longer active changes nothing", () => {
    const state = transitionPreview(INITIAL_PREVIEW_STATE, { type: "requested", ids: ["a"] }).state
    const stale = transitionPreview(state, { type: "settled", id: "b" })

    expect(stale.state).toBe(state)
  })

  test("a disposed queue issues no further reads", () => {
    const state = transitionPreview(INITIAL_PREVIEW_STATE, { type: "requested", ids: ["a"] }).state
    const disposed = transitionPreview(state, { type: "disposed" })

    expect(disposed.effects).toEqual([])
    expect(transitionPreview(disposed.state, { type: "requested", ids: ["b"] }).effects).toEqual([])
    expect(transitionPreview(disposed.state, { type: "settled", id: "a" }).effects).toEqual([])
  })
})
