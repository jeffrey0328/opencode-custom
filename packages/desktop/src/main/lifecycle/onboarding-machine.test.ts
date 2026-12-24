import { describe, expect, test } from "bun:test"
import {
  createMainOnboardingState,
  selectOnboardingPending,
  transitionMainOnboarding,
  type MainOnboardingCommand,
  type MainOnboardingEvent,
  type MainOnboardingState,
} from "./onboarding-machine"

// Folds events through the machine and keeps the commands of each step.
function replay(events: readonly MainOnboardingEvent[], from: MainOnboardingState = createMainOnboardingState()) {
  return events.reduce<{ state: MainOnboardingState; commands: (readonly MainOnboardingCommand[])[] }>(
    (result, event) => {
      const next = transitionMainOnboarding(result.state, event)

      return { state: next.state, commands: [...result.commands, next.commands] }
    },
    { state: from, commands: [] },
  )
}

const fresh: MainOnboardingEvent = { type: "initialized", complete: false }

describe("first-launch onboarding in main", () => {
  test("lets one window finish when two finish together", () => {
    // On dev both windows passed the pending check before either recorded completion, so both opened a draft.
    const run = replay([fresh, { type: "finish.requested" }, { type: "finish.requested" }])

    expect(run.commands).toEqual([[], [{ type: "persist-complete" }], []])
    expect(selectOnboardingPending(run.state)).toBe(false)
  })

  test("does nothing on a launch that already onboarded", () => {
    const completed = replay([{ type: "initialized", complete: true }]).state
    const result = transitionMainOnboarding(completed, { type: "finish.requested" })

    expect(selectOnboardingPending(completed)).toBe(false)
    expect(result.state).toBe(completed)
    expect(result.commands).toEqual([])
  })
})
