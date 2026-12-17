import { describe, expect, test } from "bun:test"
import {
  createApproveState,
  transitionApprove,
  viewApprove,
  type ApproveEffect,
  type ApproveEvent,
  type ApproveState,
} from "./approve-machine"

const REQUEST = { id: "req-1", name: "iPhone", kind: "phone", expiresIn: 60 }

// Folds the events in order, keeping every effect the machine asked for.
const replay = (
  events: readonly ApproveEvent[],
  state: ApproveState = createApproveState(REQUEST, 1_000),
) =>
  events.reduce<{ state: ApproveState; effects: readonly ApproveEffect[] }>(
    (last, event) => {
      const next = transitionApprove(last.state, event)

      return { state: next.state, effects: [...last.effects, ...next.effects] }
    },
    { state, effects: [] },
  )

const step = (state: ApproveState, event: ApproveEvent) => transitionApprove(state, event)

describe("transitionApprove", () => {
  test("approving sends the decision and the settled outcome ends the dialog", () => {
    const sending = step(createApproveState(REQUEST, 1_000), { type: "approve" })

    expect(sending.state).toEqual({ status: "sending", request: REQUEST, expiresAt: 61_000 })
    expect(sending.effects).toEqual([{ type: "send-approve", id: "req-1" }])
    // A second click while the decision is in flight does nothing.
    expect(step(sending.state, { type: "approve" }).state).toBe(sending.state)
    expect(step(sending.state, { type: "reject" }).state).toBe(sending.state)
    const decided = step(sending.state, { type: "decided", outcome: "approved" })

    expect(decided.state).toEqual({ status: "ended", outcome: "approved" })
    expect(decided.effects).toEqual([{ type: "close" }])
    // A late outcome after the end changes nothing.
    expect(step(decided.state, { type: "decided", outcome: "rejected" }).state).toBe(decided.state)
  })

  test("refusing sends the refusal and ends on its outcome", () => {
    const sending = step(createApproveState(REQUEST, 1_000), { type: "reject" })

    expect(sending.effects).toEqual([{ type: "send-reject", id: "req-1" }])
    expect(step(sending.state, { type: "decided", outcome: "rejected" }).state).toEqual({
      status: "ended",
      outcome: "rejected",
    })
  })

  test("a request the hub ends while it waits closes the dialog", () => {
    const asking = createApproveState(REQUEST, 1_000)
    const ended = step(asking, { type: "ended", outcome: "expired" })

    expect(ended.state).toEqual({ status: "ended", outcome: "expired" })
    expect(ended.effects).toEqual([{ type: "close" }])
    // The driver's window ending agrees with the hub.
    expect(step(asking, { type: "expired" }).state).toEqual({ status: "ended", outcome: "expired" })
    // A dialog past its end keeps its end.
    expect(step(ended.state, { type: "ended", outcome: "approved" }).state).toBe(ended.state)
  })

  test("a failed decision asks again, and the retry sends", () => {
    const failed = replay([{ type: "approve" }, { type: "decide.failed" }])

    expect(failed.state).toEqual({ status: "asking", request: REQUEST, expiresAt: 61_000, failed: true })
    // The failure itself produces no effect: the dialog just asks again.
    expect(failed.effects).toEqual([{ type: "send-approve", id: "req-1" }])
    expect(step(failed.state, { type: "approve" }).effects).toEqual([{ type: "send-approve", id: "req-1" }])
    // A failure that never had a decision in flight is ignored.
    const idle = asking()

    expect(step(idle, { type: "decide.failed" }).state).toBe(idle)
  })

  test("the window timer outlives a failed decision so a hung relay still ends the dialog", () => {
    const failed = replay([{ type: "approve" }, { type: "decide.failed" }]).state

    expect(step(failed, { type: "expired" }).state).toEqual({ status: "ended", outcome: "expired" })
  })

  test("disposal ends the dialog for good", () => {
    const disposed = replay([{ type: "disposed" }])

    expect(disposed.state).toEqual({ status: "disposed" })
    expect(step(disposed.state, { type: "approve" }).state).toBe(disposed.state)
    expect(step(disposed.state, { type: "ended", outcome: "approved" }).state).toBe(disposed.state)
    expect(step(disposed.state, { type: "expired" }).state).toBe(disposed.state)
  })
})

const asking = () => createApproveState(REQUEST, 1_000)

describe("viewApprove", () => {
  test("the asking view carries the requester and the countdown", () => {
    expect(viewApprove(asking(), 1_000)).toEqual({
      open: true,
      busy: false,
      failed: false,
      name: "iPhone",
      secondsLeft: 60,
    })
    expect(viewApprove(asking(), 56_500).secondsLeft).toBe(5)
    // A slept window never shows a negative countdown.
    expect(viewApprove(asking(), 90_000).secondsLeft).toBe(0)
  })

  test("the sending view is busy and the ended view is closed", () => {
    const sending = replay([{ type: "approve" }]).state

    expect(viewApprove(sending, 1_000).busy).toBe(true)
    const ended = replay([{ type: "approve" }, { type: "decided", outcome: "approved" }]).state

    expect(viewApprove(ended, 1_000)).toEqual({
      open: false,
      busy: false,
      failed: false,
      name: undefined,
      secondsLeft: 0,
    })
  })

  test("a failed decision shows the error flag while asking again", () => {
    const failed = replay([{ type: "approve" }, { type: "decide.failed" }]).state

    expect(viewApprove(failed, 1_000).failed).toBe(true)
  })
})