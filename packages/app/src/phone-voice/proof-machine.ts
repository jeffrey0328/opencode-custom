import type { ComposerPrompt } from "@/composer/types"
import type { VoiceToken } from "./machine"

type Check = {
  status: "checking"
  prompt: ComposerPrompt
  raw: string
  context: string
}

export type ProofState = { status: "idle" } | Check

export type ProofEvent =
  | { type: "check"; prompt: ComposerPrompt; raw: string; context: string }
  | { type: "completed"; attempt: Check; tokens: VoiceToken[] }
  | { type: "failed"; attempt: Check }
  | { type: "cancel" }

type ProofStep = { state: ProofState; replace?: { prompt: ComposerPrompt; tokens: VoiceToken[] } }

export function transitionProof(state: ProofState, event: ProofEvent): ProofStep {
  if (event.type === "check")
    return { state: { status: "checking", prompt: event.prompt, context: event.context, raw: event.raw } }

  if (state.status === "idle") return { state }

  if (event.type === "cancel") return { state: { status: "idle" } }

  if (state !== event.attempt) return { state }

  if (event.type === "failed" || !event.tokens.length) return { state: { status: "idle" } }

  return { state: { status: "idle" }, replace: { prompt: state.prompt, tokens: event.tokens } }
}
