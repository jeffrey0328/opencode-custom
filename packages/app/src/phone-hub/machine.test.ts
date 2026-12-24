import { expect, test } from "bun:test"
import { transition, type Mode } from "./machine"

const idle: Mode = { type: "idle" }

const CODE = "code-1"

test("pairing saves the code, waits for the computer, and ends in every outcome", () => {
  const saving = transition(idle, { type: "pair", code: CODE })

  expect(saving).toEqual({ type: "saving", code: CODE })

  const waiting = transition(saving, { type: "waiting", id: "req-1", code: CODE, expiresAt: 61_000 })

  expect(waiting).toEqual({ type: "waiting", id: "req-1", code: CODE, expiresAt: 61_000 })
  // The approval and the two failures all end the wait, and a failure keeps the code for a retry.
  expect(transition(waiting, { type: "approved" })).toEqual({ type: "saving" })
  expect(transition(waiting, { type: "declined" })).toEqual({ type: "error", key: "phoneHub.rejected", code: CODE })
  expect(transition(waiting, { type: "lapsed" })).toEqual({ type: "error", key: "phoneHub.expired", code: CODE })
  expect(transition(waiting, { type: "failed" })).toEqual({ type: "error", key: "phoneHub.error", code: CODE })
  expect(transition(waiting, { type: "cancel" })).toEqual({ type: "idle" })
  // An outcome that arrives after the wait ended changes nothing.
  expect(transition(idle, { type: "declined" })).toBe(idle)
})

test("a save that fails keeps its code, and retry asks again", () => {
  const failed = transition(transition(idle, { type: "pair", code: CODE }), { type: "failed" })

  expect(failed).toEqual({ type: "error", key: "phoneHub.error", code: CODE })
  expect(transition(failed, { type: "retry" })).toEqual({ type: "saving", code: CODE })
})

test("a second pairing link cannot start while one is saving", () => {
  const saving: Mode = { type: "saving", code: CODE }

  // The first request claims the save; a second scan or link arriving meanwhile changes nothing.
  expect(transition(saving, { type: "pair", code: "code-2" })).toBe(saving)
})

test("an invalid code ends without a retry, and a save that succeeded ends idle", () => {
  expect(transition(idle, { type: "invalid" })).toEqual({ type: "error", key: "phoneHub.invalidCode" })
  // An invalid code has nothing to retry: the user needs a new QR.
  expect(transition({ type: "error", key: "phoneHub.invalidCode" }, { type: "retry" })).toEqual({
    type: "error",
    key: "phoneHub.invalidCode",
  })
  expect(transition({ type: "saving", code: CODE }, { type: "saved" })).toEqual({ type: "idle" })
})

test("removing a device keeps its own confirm-and-save flow without a code", () => {
  const confirm = transition(idle, { type: "remove", id: "dev-1" })

  expect(confirm).toEqual({ type: "confirm", id: "dev-1" })
  // A second tap on the same row saves it; another row confirms instead.
  expect(transition(confirm, { type: "remove", id: "dev-1" })).toEqual({ type: "saving", id: "dev-1" })
  expect(transition(confirm, { type: "remove", id: "dev-2" })).toEqual({ type: "confirm", id: "dev-2" })
  expect(transition({ type: "saving", id: "dev-1" }, { type: "failed" })).toEqual({
    type: "error",
    key: "phoneHub.error",
  })
  expect(transition({ type: "saving", id: "dev-1" }, { type: "saved" })).toEqual({ type: "idle" })
})

test("scanning and cancelling stay separate from the pairing wait", () => {
  expect(transition(idle, { type: "scan" })).toEqual({ type: "scanning" })
  expect(transition({ type: "scanning" }, { type: "camera" })).toEqual({
    type: "error",
    key: "phoneHub.cameraError",
  })
  expect(transition({ type: "scanning" }, { type: "cancel" })).toEqual({ type: "idle" })
  // A cancel during the wait leaves the pairing screen.
  expect(transition({ type: "waiting", id: "req-1", code: CODE, expiresAt: 61_000 }, { type: "cancel" })).toEqual({
    type: "idle",
  })
})