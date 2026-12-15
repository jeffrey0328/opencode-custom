export type ThinkingLevel = "none" | "low" | "medium" | "high" | "xhigh" | "max"

/** The copy key for a strength, so a menu never shows the model's raw variant id. */
export function thinkingLevelLabelKey(value: string): `model.thinking.level.${ThinkingLevel}` | undefined {
  if (value === "none") return "model.thinking.level.none"

  if (value === "low") return "model.thinking.level.low"

  if (value === "medium") return "model.thinking.level.medium"

  if (value === "high") return "model.thinking.level.high"

  if (value === "xhigh") return "model.thinking.level.xhigh"

  if (value === "max") return "model.thinking.level.max"

  return undefined
}

export function defaultThinkingVariant(variants: readonly string[]) {
  const levels = variants.filter((value) => value !== "none")

  if (levels.includes("medium")) return "medium"

  return levels[Math.floor((levels.length - 1) / 2)]
}

export function thinkingMenu(variants: readonly string[], variant: string | undefined) {
  if (!variants.some((value) => value !== "none")) return []
  const toggle = variants.includes("none")
  const onlyToggle = toggle && variants.length === 2 && variants.includes("thinking")

  return [
    ...(toggle ? [{ type: "switch" as const }] : []),
    ...(variant === "none" || onlyToggle
      ? []
      : variants.flatMap((value) => (value === "none" ? [] : [{ type: "level" as const, value }]))),
  ]
}
