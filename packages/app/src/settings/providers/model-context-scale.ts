export const contextMarks = [
  { value: 32_000, label: "32K" },
  { value: 64_000, label: "64K" },
  { value: 128_000, label: "128K" },
  { value: 200_000, label: "200K" },
  { value: 256_000, label: "256K" },
  { value: 400_000, label: "400K" },
  { value: 512_000, label: "512K" },
  { value: 1_000_000, label: "1M" },
  { value: 1_048_576, label: "" },
  { value: 2_000_000, label: "2M" },
]

export const contextMax = contextMarks.length * 100

export function isValidContext(value: string) {
  if (value === "") return true

  return /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) && Number(value) > 0
}

export function contextPosition(value: string) {
  if (!value) return 0

  const number = Number(value)

  if (!Number.isFinite(number) || number <= 0) return 1

  const index = contextMarks.findIndex((mark) => number <= mark.value)

  if (index === -1) return contextMax

  const lower = index === 0 ? 0 : contextMarks[index - 1].value

  return Math.max(1, Math.round(index * 100 + ((number - lower) / (contextMarks[index].value - lower)) * 100))
}

export function contextValue(position: number, snap = false) {
  const bounded = Math.max(0, Math.min(contextMax, Math.round(position)))

  if (bounded === 0) return ""

  const nearest = Math.round(bounded / 100) * 100
  const point = snap && nearest > 0 && Math.abs(bounded - nearest) <= 10 ? nearest : bounded
  const index = Math.min(Math.ceil(point / 100) - 1, contextMarks.length - 1)
  const lower = index === 0 ? 0 : contextMarks[index - 1].value

  return String(Math.max(1, Math.round(lower + (contextMarks[index].value - lower) * ((point - index * 100) / 100))))
}
