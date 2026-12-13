import { expect, test } from "bun:test"
import { transitionArchive, type ArchiveState } from "./machine"

test("archive operations reject duplicate and stale results and stop after disposal", () => {
  const initial: ArchiveState = { status: "idle", attempt: 0 }
  const running = transitionArchive(initial, { type: "start" })

  expect(running).toEqual({ status: "running", attempt: 1 })
  expect(transitionArchive(running, { type: "start" })).toBe(running)
  expect(transitionArchive(running, { type: "finished", attempt: 0 })).toBe(running)
  const idle = transitionArchive(running, { type: "finished", attempt: 1 })
  const next = transitionArchive(idle, { type: "start" })

  expect(transitionArchive(next, { type: "finished", attempt: 1 })).toBe(next)
  const disposed = transitionArchive(next, { type: "disposed" })

  expect(transitionArchive(disposed, { type: "finished", attempt: 2 })).toBe(disposed)
  expect(transitionArchive(disposed, { type: "start" })).toBe(disposed)
})
