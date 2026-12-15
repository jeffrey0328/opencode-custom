import { expect, test } from "bun:test"
import { createRoot } from "solid-js"
import { createVisibilityQueue } from "./visibility-queue"

test("closing the owner does not discard queued hides, even when a write fails", async () => {
  const a = { providerID: "p", modelID: "a" }
  const b = { providerID: "p", modelID: "b" }
  const started: string[] = []
  const errors: string[] = []
  const first = Promise.withResolvers<void>()
  const done = Promise.withResolvers<void>()
  let dispose = () => {}

  const queue = createRoot((close) => {
    dispose = close

    return createVisibilityQueue({
      write: async (key) => {
        started.push(key.modelID)

        if (key.modelID === "a") return first.promise
      },
      sync: async () => done.resolve(),
      error: () => errors.push("failed"),
    })
  })

  queue.hide(a)
  queue.hide(b)
  dispose()
  first.reject(new Error("failed"))
  await done.promise
  expect(started).toEqual(["a", "b"])
  expect(errors).toEqual(["failed"])
})
