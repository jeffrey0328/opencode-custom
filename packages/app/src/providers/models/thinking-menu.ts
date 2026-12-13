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
