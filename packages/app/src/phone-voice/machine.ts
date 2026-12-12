export type VoiceToken = {
  raw: string
  text: string
  corrected: boolean
  reverted: boolean
}

export type VoiceState =
  | { status: "idle" }
  | { status: "connecting" }
  | { status: "listening" | "finishing"; tokens: VoiceToken[]; interim: string; reading?: boolean }
  | { status: "review"; tokens: VoiceToken[] }
  | { status: "error"; message: string }

export type VoiceEvent =
  | { type: "connect" }
  | { type: "started" }
  | { type: "finish" }
  | { type: "scroll"; atEnd: boolean }
  | { type: "result"; tokens: VoiceToken[]; interim: string }
  | { type: "finished"; empty: string }
  | { type: "failed"; message: string }
  | { type: "revert"; index: number }
  | { type: "reset" }

export function transitionVoice(state: VoiceState, event: VoiceEvent): VoiceState {
  if (event.type === "reset") return { status: "idle" }

  if (event.type === "connect" && (state.status === "idle" || state.status === "error")) return { status: "connecting" }

  if (event.type === "started" && state.status === "connecting") return { status: "listening", tokens: [], interim: "" }

  if (event.type === "finish" && state.status === "listening") return { ...state, status: "finishing" }

  const recording = state.status === "listening" || state.status === "finishing"

  if (event.type === "failed" && state.status === "connecting")
    return { status: "error", message: event.message }

  if (event.type === "scroll" && recording) {
    if (!!state.reading === !event.atEnd) return state

    return { ...state, reading: !event.atEnd }
  }

  if (event.type === "result" && recording) {
    return { ...state, tokens: event.tokens, interim: event.interim }
  }

  if ((event.type === "finished" || event.type === "failed") && recording) {
    // Some recognizers stop after the last partial result, without ever marking it final.
    const tokens = state.interim.trim() ? [...state.tokens, ...transcript(state.interim, [], "", false)] : state.tokens

    if (!voiceText(tokens).trim())
      return { status: "error", message: event.type === "failed" ? event.message : event.empty }

    return { status: "review", tokens }
  }

  if (event.type === "revert" && state.status === "review") {
    return {
      ...state,
      tokens: state.tokens.map((token, index) =>
        index === event.index && token.corrected && !token.reverted
          ? { ...token, text: token.raw, reverted: true }
          : token,
      ),
    }
  }

  return state
}

export function voiceCapture(state: VoiceState) {
  if (state.status === "listening" || state.status === "finishing") return state
}

export function contextualCorrection(raw: string, alternatives: string[], context: string, enabled: boolean) {
  if (!enabled) return { text: raw, corrected: false }

  const candidate = alternatives
    .filter((alternative) => alternative !== raw && alternative.length > 1 && context.includes(alternative))
    .sort((left, right) => right.length - left.length)[0]

  return candidate ? { text: candidate, corrected: true } : { text: raw, corrected: false }
}

/** Recognition alternatives are often whole utterances. Only replace the words supported by the conversation. */
export function transcript(raw: string, alternatives: string[], context: string, enabled: boolean): VoiceToken[] {
  const unchanged = (text: string) => ({ raw: text, text, corrected: false, reverted: false })

  if (!enabled || !context) return [unchanged(raw)]

  const whole = contextualCorrection(raw, alternatives, context, true)

  if (whole.corrected && !context.includes(raw)) return [{ ...unchanged(raw), ...whole }]

  const original = Array.from(raw)

  const candidates = alternatives.flatMap((value) => {
    const list = Array.from(value)

    return value !== raw && list.length === original.length ? [list] : []
  })

  const tokens: VoiceToken[] = []

  // Equal-length homophones keep their character offsets even when the segmenter splits the two words differently.
  for (let index = 0; index < original.length; ) {
    const widths = Array.from({ length: Math.min(12, original.length - index) }, (_, i) => i + 1).reverse()

    const match = widths.find((width) => {
      const source = original.slice(index, index + width).join("")

      if (width < 2 || context.includes(source)) return false

      return candidates.some((list) => context.includes(list.slice(index, index + width).join("")))
    })

    if (!match) {
      tokens.push(unchanged(original[index++]))
      continue
    }

    const source = original.slice(index, index + match).join("")
    const choices = candidates.map((list) => list.slice(index, index + match).join(""))

    tokens.push({ ...unchanged(source), ...contextualCorrection(source, choices, context, true) })
    index += match
  }

  return tokens
}

export function voiceText(tokens: VoiceToken[]) {
  return tokens.map((token) => token.text).join("")
}

export function speechErrorMessageKey(error: string) {
  if (error === "not-allowed" || error === "service-not-allowed") return "phoneVoice.error.permission"

  if (error === "audio-capture") return "phoneVoice.error.audio"

  if (error === "no-speech") return "phoneVoice.error.noSpeech"

  if (error === "network") return "phoneVoice.error.network"

  if (error === "language-not-supported") return "phoneVoice.error.language"

  if (error === "aborted") return "phoneVoice.error.aborted"

  return "phoneVoice.error.generic"
}
