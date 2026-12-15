export function resolveAgent<T extends { name: string }>(items: T[], name?: string) {
  return items.find((item) => item.name === name) ?? items.find((item) => item.name === "build") ?? items[0]
}

/** The agents the composer's picker offers: primary agents that are not hidden. */
export function pickerAgents<T extends { mode?: string; hidden?: boolean }>(items: T[]) {
  return items.filter((item) => item.mode !== "subagent" && !item.hidden)
}

/**
 * The agent a composer sends with. While its picker is hidden it always builds, so a Session or draft that recorded
 * another choice cannot keep using it. Only parent Sessions render a composer (`session-composer-region.tsx`); a
 * subagent Session shows its agent and a way back instead, so this never rewrites one.
 */
export function resolveComposerAgent<T extends { name: string }>(
  items: T[],
  stored: string | undefined,
  visible: boolean,
) {
  return resolveAgent(items, visible ? (stored ?? items[0]?.name) : "build")
}
