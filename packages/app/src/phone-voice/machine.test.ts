import { describe, expect, test } from "bun:test"
import { contextualCorrection, speechErrorMessageKey, transcript, transitionVoice, voiceText } from "./machine"

describe("phone voice transcript", () => {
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
    expect(transitionVoice(idle, { type: "finished" })).toBe(idle)
  })

  test("maps browser recognition failures to actionable messages", () => {
    expect(speechErrorMessageKey("not-allowed")).toBe("phoneVoice.error.permission")
    expect(speechErrorMessageKey("audio-capture")).toBe("phoneVoice.error.audio")
    expect(speechErrorMessageKey("no-speech")).toBe("phoneVoice.error.noSpeech")
    expect(speechErrorMessageKey("network")).toBe("phoneVoice.error.network")
    expect(speechErrorMessageKey("unexpected-browser-error")).toBe("phoneVoice.error.generic")
  })
})
