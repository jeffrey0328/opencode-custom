import { expect, test } from "bun:test"
import { compareConversations, type ConversationOrder } from "./conversation-order"

test.each(["updated", "created", "attention"] satisfies ConversationOrder[])(
  "%s order does not change when completed and failed conversations are read",
  (order) => {
    const finished = {
      key: "finished",
      status: "done" as const,
      session: { time: { created: 4, updated: 6, idle: 6 }, outcome: "succeeded" as const },
    }

    const failed = {
      key: "failed",
      status: "failed" as const,
      session: { time: { created: 1, updated: 2, idle: 2 }, outcome: "failed" as const },
    }

    const idle = { key: "idle", status: "ready" as const, session: { time: { created: 3, updated: 5 } } }
    const before = [finished, failed, idle]

    const after = [
      {
        ...finished,
        status: "ready" as const,
        session: { ...finished.session, time: { ...finished.session.time, viewed: 6 } },
      },
      {
        ...failed,
        status: "ready" as const,
        session: { ...failed.session, time: { ...failed.session.time, viewed: 2 } },
      },
      idle,
    ]

    const keys = (items: Parameters<typeof compareConversations>[1][]) =>
      items.toSorted((a, b) => compareConversations(order, a, b)).map((item) => item.key)

    expect(keys(after)).toEqual(keys(before))
    expect(keys(before)).toEqual(
      order === "attention" ? ["failed", "finished", "idle"] : ["finished", "idle", "failed"],
    )
  },
)
