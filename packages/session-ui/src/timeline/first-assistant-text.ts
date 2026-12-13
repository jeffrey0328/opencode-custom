import { Predicate } from "effect"
import type { SessionMessageAssistant } from "@opencode/client/promise"
import { TimelineRow, type PartRef } from "./timeline-row"

/** Finds a turn's first projected text without scanning other turns. */
export function firstAssistantText(
  rows: readonly TimelineRow.TimelineRow[],
  start: number | undefined,
  end: number | undefined,
  resolve: (ref: PartRef) => SessionMessageAssistant["content"][number] | undefined,
) {
  if (start === undefined || end === undefined) return

  for (let index = start; index <= end; index++) {
    const row = rows[index]

    if (!row || !Predicate.isTagged(row, "AssistantPart")) continue

    const refs = row.group.type === "part" ? [row.group.ref] : row.group.refs

    const first = refs.find((ref) => {
      const content = resolve(ref)

      return content?.type === "text" && !!content.text.trim()
    })

    if (first) return first
  }
}
