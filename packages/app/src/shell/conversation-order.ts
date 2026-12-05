import type { InboxStatus } from "@/shell/titlebar/inbox-model"
import type { SessionInfo } from "@opencode/client/promise"

export type ConversationOrder = "updated" | "created" | "attention"

type Conversation = {
  key: string
  status: InboxStatus
  session: Pick<SessionInfo, "time" | "outcome">
}

function attention(entry: Conversation) {
  if (entry.status === "approval" || entry.status === "input") return 0

  if (entry.status === "working") return 2

  if (entry.session.outcome === "failed") return 1

  // Read state controls the badge, not the position of a finished conversation.
  return 3
}

export function compareConversations(order: ConversationOrder, a: Conversation, b: Conversation) {
  const date = order === "created" ? "created" : "updated"
  const priority = order === "attention" ? attention(a) - attention(b) : 0

  return priority || b.session.time[date] - a.session.time[date] || a.key.localeCompare(b.key)
}
