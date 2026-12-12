import { describe, expect, test } from "bun:test"
import { contextualCorrection, speechErrorMessageKey, transcript, transitionVoice, voiceText } from "./machine"

describe("phone voice transcript", () => {
  test("a network drop keeps recognized words but a cancellation discards them", () => {
    const partial = transitionVoice(
      { status: "listening", tokens: [], interim: "" },
      { type: "result", tokens: transcript("请检查", [], "", false), interim: "手机端" },
    )

    const error = { type: "failed", message: "network" } as const
    const saved = transitionVoice(partial, error)
    expect(saved.status === "review" && voiceText(saved.tokens)).toBe("请检查手机端")
    const cancelled = transitionVoice(partial, { type: "reset" })
    expect(transitionVoice(cancelled, error)).toBe(cancelled)
  })

  test("reading older lines pauses following only until the speaker returns to the bottom", () => {
    const listening = transitionVoice({ status: "connecting" }, { type: "started" })
    const reading = transitionVoice(listening, { type: "scroll", atEnd: false })
    const next = transitionVoice(reading, { type: "result", tokens: [], interim: "下一句" })
    expect(next.status === "listening" && next.reading).toBe(true)
    const end = transitionVoice(next, { type: "scroll", atEnd: true })
    expect(end.status === "listening" && end.reading).toBe(false)
  })

  test("corrects two terms in a new sentence and lets the speaker undo just one", () => {
    const raw = "请检查手机段的输入矿"
    const choices = ["请检查手机端的输入框"]
    const context = "手机端，输入框"
    const tokens = transcript(raw, choices, context, true)

    expect(tokens.filter((token) => token.corrected).map((token) => token.text)).toEqual(["手机端", "输入框"])
    expect(voiceText(transcript(raw, choices, context, false))).toBe(raw)

    const review = transitionVoice(
      { status: "review", tokens },
      { type: "revert", index: tokens.findIndex((token) => token.corrected) },
    )

    expect(review.status === "review" && voiceText(review.tokens)).toBe("请检查手机段的输入框")
  })

  test("uses a context term only when speech recognition supplied it as an alternative", () => {
    expect(contextualCorrection("手机段", ["手机段", "手机端"], "请改手机端输入框", true)).toEqual({
      text: "手机端",
      corrected: true,
    })
    expect(contextualCorrection("手机段", ["手机段"], "请改手机端输入框", true)).toEqual({
      text: "手机段",
      corrected: false,
    })
    expect(contextualCorrection("手机段", ["手机段", "手机端"], "请改手机端输入框", false)).toEqual({
      text: "手机段",
      corrected: false,
    })
  })

  test("undoes only the selected correction and preserves remaining words", () => {
    const reviewed = transitionVoice(
      {
        status: "review",
        tokens: [
          { raw: "手机段", text: "手机端", corrected: true, reverted: false },
          { raw: "输入框", text: "输入框", corrected: false, reverted: false },
        ],
      },
      { type: "revert", index: 0 },
    )

    expect(reviewed.status).toBe("review")

    if (reviewed.status !== "review") return
    expect(voiceText(reviewed.tokens)).toBe("手机段输入框")
    expect(reviewed.tokens[1].text).toBe("输入框")
  })

  test("ignores results outside the listening phase", () => {
    const idle = { status: "idle" } as const
    expect(transitionVoice(idle, { type: "finished", empty: "empty" })).toBe(idle)
  })

  test("a stalled finish keeps the last partial text for review and ignores a late error", () => {
    const connecting = transitionVoice({ status: "idle" }, { type: "connect" })
    const listening = transitionVoice(connecting, { type: "started" })
    const partial = transitionVoice(listening, { type: "result", tokens: [], interim: "明天下午三点开会" })
    const pending = transitionVoice(partial, { type: "finish" })
    expect(pending.status).toBe("finishing")
    expect(transitionVoice(pending, { type: "finish" })).toBe(pending)
    const review = transitionVoice(pending, { type: "finished", empty: "timeout" })
    expect(review.status === "review" && voiceText(review.tokens)).toBe("明天下午三点开会")
    expect(transitionVoice(review, { type: "failed", message: "late" })).toBe(review)
  })

  test("a silent recognizer can time out, retry and deliver its final words after the checkmark", () => {
    const pending = transitionVoice({ status: "listening", tokens: [], interim: "" }, { type: "finish" })
    const error = transitionVoice(pending, { type: "finished", empty: "timeout" })
    expect(error).toEqual({ status: "error", message: "timeout" })
    const retry = transitionVoice(error, { type: "connect" })
    const next = transitionVoice(transitionVoice(retry, { type: "started" }), { type: "finish" })
    const tokens = transcript("会议", [], "", false)
    const final = transitionVoice(next, { type: "result", tokens, interim: "" })
    expect(transitionVoice(final, { type: "finished", empty: "empty" })).toEqual({ status: "review", tokens })
    const cancelled = transitionVoice(next, { type: "reset" })
    expect(transitionVoice(cancelled, { type: "result", tokens, interim: "" })).toBe(cancelled)
  })

  test("maps browser recognition failures to actionable messages", () => {
    expect(speechErrorMessageKey("not-allowed")).toBe("phoneVoice.error.permission")
    expect(speechErrorMessageKey("audio-capture")).toBe("phoneVoice.error.audio")
    expect(speechErrorMessageKey("no-speech")).toBe("phoneVoice.error.noSpeech")
    expect(speechErrorMessageKey("network")).toBe("phoneVoice.error.network")
    expect(speechErrorMessageKey("unexpected-browser-error")).toBe("phoneVoice.error.generic")
  })
})
