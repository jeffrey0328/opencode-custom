import type { SessionMessageInfo } from "@opencode/client/promise"
import { Option, Schema } from "effect"
import { createMemo, mapArray, type Accessor } from "solid-js"

export type TodoStatus = "pending" | "in_progress" | "completed" | "cancelled"

export type Todo = {
  content: string
  status: TodoStatus
}

const decodeTodos = Schema.decodeUnknownOption(Schema.Array(Schema.Unknown))

const decodeTodo = Schema.decodeUnknownOption(Schema.Struct({ content: Schema.String, status: Schema.Unknown }))

const decodeStatus = Schema.decodeUnknownOption(
  Schema.Union([
    Schema.Literal("pending"),
    Schema.Literal("in_progress"),
    Schema.Literal("completed"),
    Schema.Literal("cancelled"),
  ]),
)

/**
 * The conversation's current task list: the input of the newest completed `todowrite` call. An unfinished list stays
 * across later user messages, finished items included, so the plan survives the next request. A fully finished list
 * hides once a newer user message lands, until a newer list replaces it. The walk back stops only at a list, and
 * every message is read through its own memo, so a history page that lands or a tool that updates reads only what
 * changed.
 */
export function sessionTodos(
  messages: Accessor<readonly SessionMessageInfo[]>,
  boundary: Accessor<string | undefined> = () => undefined,
): Accessor<Todo[]> {
  const entries = mapArray(messages, (message) => createMemo(() => listed(message)))

  return createMemo(() => {
    const list = entries()
    const end = boundary()
    let userMessage = false

    for (let index = list.length - 1; index >= 0; index--) {
      const entry = list[index]!()

      if (end && entry.id >= end) continue

      if (entry.type === "todos") return userMessage && entry.todos.every(todoFinished) ? [] : entry.todos

      if (entry.type === "user") userMessage = true
    }

    return []
  })
}

type Entry = { id: string; type: "user" | "other" } | { id: string; type: "todos"; todos: Todo[] }

function listed(message: SessionMessageInfo): Entry {
  if (message.type === "user") return { id: message.id, type: "user" }

  const call =
    message.type === "assistant"
      ? message.content.findLast(
          (item) => item.type === "tool" && item.name === "todowrite" && item.state.status === "completed",
        )
      : undefined

  if (call?.type !== "tool" || call.state.status !== "completed") return { id: message.id, type: "other" }

  const todos = Option.getOrElse(decodeTodos(call.state.input.todos), () => []).flatMap((item) => {
    const todo = decodeTodo(item)

    if (Option.isNone(todo) || !todo.value.content) return []

    return [{ content: todo.value.content, status: Option.getOrNull(decodeStatus(todo.value.status)) ?? "pending" }]
  })

  return { id: message.id, type: "todos", todos }
}

/** The todo the agent is on: the one in progress, else the next pending one, else the last finished one. */
export function currentTodo(todos: readonly Todo[]) {
  return (
    todos.find((todo) => todo.status === "in_progress") ??
    todos.find((todo) => todo.status === "pending") ??
    todos.findLast((todo) => todo.status === "completed") ??
    todos[0]
  )
}

export const todoFinished = (todo: Todo) => todo.status === "completed" || todo.status === "cancelled"
