import { expect, test } from "bun:test"
import { pickerAgents, resolveAgent, resolveComposerAgent } from "./agent"

const agents = [{ name: "plan" }, { name: "build" }, { name: "custom" }]

const rows: { name: string; agents: { name: string }[]; requested?: string; expected: string }[] = [
  { name: "the requested available agent", agents, requested: "custom", expected: "custom" },
  { name: "build without a request", agents, requested: undefined, expected: "build" },
  { name: "build for a missing agent", agents, requested: "missing", expected: "build" },
  {
    name: "the first agent when build is unavailable",
    agents: [{ name: "custom" }],
    requested: "missing",
    expected: "custom",
  },
]

test.each(rows)("resolveAgent uses $name", (row) => {
  expect(resolveAgent(row.agents, row.requested)?.name).toBe(row.expected)
})

// The Location's agents as the app reads them: the picker drops the subagent and the hidden one.
const listed = [
  { name: "plan", mode: "primary", hidden: false },
  { name: "build", mode: "primary", hidden: false },
  { name: "explore", mode: "subagent", hidden: false },
  { name: "probe", mode: "primary", hidden: true },
]

const composer: { name: string; stored?: string; visible: boolean; expected: string }[] = [
  {
    name: "build for a Session that recorded plan while the picker is hidden",
    stored: "plan",
    visible: false,
    expected: "build",
  },
  {
    name: "build for a Session that recorded a subagent while the picker is hidden",
    stored: "explore",
    visible: false,
    expected: "build",
  },
  { name: "build for a Session without a recorded agent while the picker is hidden", visible: false, expected: "build" },
  { name: "the recorded agent of a Session while the picker is shown", stored: "plan", visible: true, expected: "plan" },
  { name: "the picker's first agent while it is shown and nothing is recorded", visible: true, expected: "plan" },
  { name: "build for a Session whose recorded agent is gone", stored: "removed", visible: true, expected: "build" },
]

test("the picker leaves out subagents and hidden agents", () => {
  expect(pickerAgents(listed).map((item) => item.name)).toEqual(["plan", "build"])
})

test.each(composer)("a composer resolves $name", (row) => {
  const resolved = resolveComposerAgent(pickerAgents(listed), row.stored, row.visible)

  expect(resolved?.name).toBe(row.expected)
})
