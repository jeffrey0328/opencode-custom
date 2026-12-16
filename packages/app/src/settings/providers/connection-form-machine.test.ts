import { expect, test } from "bun:test"
import { transitionConnectionSetup, type ConnectionSetupState } from "./connection-form-machine"

test("a failed model reset retries with the same new credential without another sign-in", () => {
  const initial: ConnectionSetupState = { status: "loading" }
  const ready = transitionConnectionSetup(initial, { type: "loaded", before: ["old"] })
  const identifying = transitionConnectionSetup(ready, { type: "connected" })
  const saving = transitionConnectionSetup(identifying, { type: "identified", credentialID: "new" })
  const failed = transitionConnectionSetup(saving, { type: "failed", error: "offline" })

  expect(transitionConnectionSetup(failed, { type: "retry" })).toEqual(saving)
  expect(transitionConnectionSetup(failed, { type: "connected" })).toBe(failed)
  expect(transitionConnectionSetup(saving, { type: "saved" })).toEqual({ status: "done" })
})

test("identification errors retry against the original accounts and late results cannot restart a disposed setup", () => {
  const identifying: ConnectionSetupState = { status: "identifying", before: ["old"] }
  const failed = transitionConnectionSetup(identifying, { type: "failed", error: "ambiguous" })

  expect(transitionConnectionSetup(failed, { type: "retry" })).toEqual(identifying)
  const disposed = transitionConnectionSetup(identifying, { type: "disposed" })

  expect(transitionConnectionSetup(disposed, { type: "identified", credentialID: "new" })).toBe(disposed)
})
