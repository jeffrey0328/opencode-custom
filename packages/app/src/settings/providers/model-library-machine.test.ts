import { describe, expect, test } from "bun:test"
import { transitionLibrary, unverifiedModels, type LibraryState } from "./model-library-machine"

describe("model library operations", () => {
  test("switching connections cancels a verification and rejects its late result", () => {
    const running = transitionLibrary(
      { status: "idle", next: 1 },
      {
        type: "start",
        operation: { type: "models.resolve", providerID: "p", models: { a: { visible: true } } },
      },
    )

    const switched = transitionLibrary(running, { type: "connection.changed" })
    expect(switched).toEqual({ status: "idle", next: 2 })
    expect(transitionLibrary(switched, { type: "success", attempt: 1 })).toBe(switched)
  })
  test("switching connections clears an idle failure without changing the next attempt", () => {
    const failed: LibraryState = { status: "idle", next: 3, error: "previous connection failed" }
    const switched = transitionLibrary(failed, { type: "connection.changed" })

    expect(switched).toEqual({ status: "idle", next: 3 })
    expect(transitionLibrary(switched, { type: "connection.changed" })).toBe(switched)
  })
  test("keeps only unsuccessful and unfinished models selected for retry", () => {
    expect(unverifiedModels(["a", "b", "c"], { a: "ok", b: "quota" })).toEqual(["b", "c"])
  })
  test("saving immediately supersedes autocomplete and ignores its late failure", () => {
    const suggesting = transitionLibrary(
      { status: "idle", next: 1 },
      { type: "start", operation: { type: "suggest", providerID: "p", id: "m" } },
    )

    const saving = transitionLibrary(suggesting, {
      type: "start",
      operation: { type: "models.resolve", providerID: "p", models: { m: { visible: true } } },
    })

    expect(saving).toMatchObject({ status: "running", attempt: 2, operation: { type: "models.resolve" } })
    expect(transitionLibrary(saving, { type: "failure", attempt: 1, error: "offline" })).toBe(saving)
    expect(transitionLibrary(saving, { type: "success", attempt: 2 })).toEqual({ status: "idle", next: 3 })
  })

  test("claims writes synchronously and ignores stale results", () => {
    const initial: LibraryState = { status: "idle", next: 1 }

    const running = transitionLibrary(initial, {
      type: "start",
      operation: { type: "library.save", id: "a", parameters: {} },
    })

    expect(
      transitionLibrary(running, { type: "start", operation: { type: "library.save", id: "b", parameters: null } }),
    ).toBe(running)
    expect(transitionLibrary(running, { type: "success", attempt: 0 })).toBe(running)
    const idle = transitionLibrary(running, { type: "success", attempt: 1 })
    expect(idle).toEqual({ status: "idle", next: 2 })
    const next = transitionLibrary(idle, { type: "start", operation: { type: "discover", providerID: "p" } })
    expect(transitionLibrary(next, { type: "success", attempt: 1 })).toBe(next)
  })

  test("failure, timeout and disposal settle without accepting late results", () => {
    const start: LibraryState = { status: "idle", next: 1 }

    const running = transitionLibrary(start, {
      type: "start",
      operation: { type: "suggest", providerID: "p", id: "m" },
    })

    expect(transitionLibrary(running, { type: "failure", attempt: 1, error: "bad" })).toEqual({
      status: "idle",
      next: 2,
      error: "bad",
    })
    expect(transitionLibrary(running, { type: "timeout", attempt: 1 }).status).toBe("idle")
    const disposed = transitionLibrary(running, { type: "dispose" })
    expect(transitionLibrary(disposed, { type: "success", attempt: 1 })).toBe(disposed)
  })
})
