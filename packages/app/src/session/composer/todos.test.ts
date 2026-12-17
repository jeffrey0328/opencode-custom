import { describe, expect, test } from "bun:test"
import type { SessionMessageInfo } from "@opencode/client/promise"
import { createRoot, createSignal } from "solid-js"
import { sessionTodos, type Todo, type TodoStatus } from "./todos"

const step = (index: number, status: TodoStatus): Todo => ({ content: `Step ${index + 1}`, status })

const user = (id: string, created: number): SessionMessageInfo => ({
  id,
  type: "user",
  text: "Next request",
  time: { created },
})

const plan = (id: string, created: number, statuses: readonly TodoStatus[]): SessionMessageInfo => {
  const todos = statuses.map((status, index) => step(index, status))

  return {
    id,
    type: "assistant",
    agent: "build",
    model: { id: "model", providerID: "provider" },
    content: [
      {
        type: "tool",
        id: `call_${id}`,
        name: "todowrite",
        state: {
          status: "completed",
          input: { todos },
          content: [{ type: "text", text: "Todos updated" }],
          metadata: { todos },
        },
        time: { created, ran: created + 1, completed: created + 2 },
      },
    ],
    time: { created },
  }
}

describe("sessionTodos", () => {
  test("keeps an unfinished plan, its finished items included, across a later user message", () => {
    createRoot(() => {
      const todos = sessionTodos(() => [
        user("msg_1", 1),
        plan("msg_2", 2, ["completed", "in_progress", "pending"]),
        user("msg_3", 3),
      ])

      expect(todos()).toEqual([step(0, "completed"), step(1, "in_progress"), step(2, "pending")])
    })
  })

  test("hides a finished plan once a newer user message lands", () => {
    createRoot(() => {
      const [messages, setMessages] = createSignal<readonly SessionMessageInfo[]>([
        user("msg_1", 1),
        plan("msg_2", 2, ["completed", "completed", "cancelled"]),
      ])

      const todos = sessionTodos(messages)

      // Nothing new from the user yet: the finished list stays in its finished state.
      expect(todos()).toHaveLength(3)

      setMessages([...messages(), user("msg_3", 3)])

      expect(todos()).toEqual([])
    })
  })

  test("shows a new plan that replaces the hidden finished one", () => {
    createRoot(() => {
      const todos = sessionTodos(() => [
        user("msg_1", 1),
        plan("msg_2", 2, ["completed", "completed"]),
        user("msg_3", 3),
        plan("msg_4", 4, ["in_progress", "pending"]),
      ])

      expect(todos()).toEqual([step(0, "in_progress"), step(1, "pending")])
    })
  })

  test("ignores messages at and after the revert boundary", () => {
    createRoot(() => {
      const todos = sessionTodos(
        () => [user("msg_1", 1), plan("msg_2", 2, ["completed", "completed"]), user("msg_3", 3)],
        () => "msg_3",
      )

      // The user message at the boundary is outside the reverted view, so it does not clear the finished list.
      expect(todos()).toHaveLength(2)
    })
  })
})