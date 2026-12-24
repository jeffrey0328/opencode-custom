/**
 * First-launch onboarding as main sees it, for every window at once. The first window to finish claims the run, so a
 * second window that finishes too opens no draft.
 */
export type MainOnboardingState =
  /** Startup has not decided yet whether this is a first launch. */
  { readonly status: "unknown" } | { readonly status: "pending" } | { readonly status: "completed" }

export type MainOnboardingEvent =
  | { readonly type: "initialized"; readonly complete: boolean }
  | { readonly type: "finish.requested" }

export type MainOnboardingCommand =
  /** Records that onboarding completed, so later launches skip it. */
  { readonly type: "persist-complete" }

export type MainOnboardingTransition = {
  readonly state: MainOnboardingState
  readonly commands: readonly MainOnboardingCommand[]
}

const UNKNOWN: MainOnboardingState = Object.freeze({ status: "unknown" })

const PENDING: MainOnboardingState = Object.freeze({ status: "pending" })

const COMPLETED: MainOnboardingState = Object.freeze({ status: "completed" })

export function createMainOnboardingState(): MainOnboardingState {
  return UNKNOWN
}

export function transitionMainOnboarding(
  state: MainOnboardingState,
  event: MainOnboardingEvent,
): MainOnboardingTransition {
  switch (event.type) {
    case "initialized":
      if (state.status !== "unknown") return unchanged(state)

      return { state: event.complete ? COMPLETED : PENDING, commands: [] }

    case "finish.requested":
      // Another window already claimed the run, or it completed.
      if (state.status !== "pending") return unchanged(state)

      return { state: COMPLETED, commands: [{ type: "persist-complete" }] }
  }
}

/** Whether a window should still run onboarding. */
export const selectOnboardingPending = (state: MainOnboardingState) => state.status === "pending"

function unchanged(state: MainOnboardingState): MainOnboardingTransition {
  return { state, commands: [] }
}
