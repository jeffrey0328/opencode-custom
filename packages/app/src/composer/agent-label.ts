export type BuiltinAgentLabelKey = "agent.build" | "agent.plan"

/** The copy key for a built-in agent, whose id stays the same for the API. */
export function builtinAgentLabelKey(name: string): BuiltinAgentLabelKey | undefined {
  if (name === "build") return "agent.build"
  if (name === "plan") return "agent.plan"
  return undefined
}
