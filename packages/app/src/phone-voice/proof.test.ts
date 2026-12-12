import { expect, test } from "bun:test"
import { transitionVoice, voiceText } from "./machine"
import { proofPrompt, proofTokens } from "./proof"
import { transitionProof } from "./proof-machine"

const raw = "检查手机段，的输入矿。明天，不对，后天发。"

const context = "手机端的输入框"

const response = JSON.stringify([
  { raw: "手机段", text: "手机端" },
  { raw: "输入矿", text: "输入框" },
  { raw: "明天，不对，后天", text: "后天" },
])

test("checks a whole utterance and restores just one correction without rewriting punctuation", () => {
  const prompt = proofPrompt(raw, context)
  expect(prompt).toContain(raw)
  expect(prompt).toContain(context)
  const tokens = proofTokens(raw, context, response)
  expect(voiceText(tokens)).toBe("检查手机端，的输入框。后天发。")
  expect(tokens.map((token) => token.raw).join("")).toBe(raw)

  const result = transitionVoice(
    { status: "review", tokens },
    { type: "revert", index: tokens.findIndex((token) => token.raw === "输入矿") },
  )

  expect(result.status === "review" && voiceText(result.tokens)).toBe("检查手机端，的输入矿。后天发。")
})

test("ignores ambiguous edits, invented words, changed facts and replies outside the correction format", () => {
  for (const [source, target] of [
    ["23点", "24点"],
    ["三点", "两点"],
    ["不发布", "发布"],
    ["BlackBean", "BlackBerry"],
    ["明天改成后天", "后天"],
    ["李明", "王明"],
  ]) {
    const reply = JSON.stringify([{ raw: source, text: target }])
    expect(proofTokens(source, target === "王明" ? "" : target, reply)).toEqual([])
  }

  expect(proofTokens("手机段，手机段", context, response)).toEqual([])
  expect(proofTokens(raw, context, "整句重写")).toEqual([])
  expect(proofTokens(raw, context, "[]")).toEqual([])
})

test("an edit, disposal, timeout or new dictation makes a late result inert, even with the same words", () => {
  const first = transitionProof({ status: "idle" }, { type: "check", raw, context, prompt: [] }).state
  expect(first.status).toBe("checking")

  if (first.status !== "checking") return
  const done = { type: "completed", attempt: first, tokens: proofTokens(raw, context, response) } as const
  const cancelled = transitionProof(first, { type: "cancel" }).state
  const failed = transitionProof(first, { type: "failed", attempt: first }).state
  const next = transitionProof(first, { type: "check", raw, context, prompt: [] }).state
  expect(transitionProof(cancelled, done).replace).toBeUndefined()
  expect(transitionProof(failed, done).replace).toBeUndefined()
  expect(transitionProof(next, done)).toEqual({ state: next })
  const accepted = transitionProof(first, done)
  expect(accepted.replace?.prompt).toBe(first.prompt)
  expect(transitionProof(accepted.state, done).replace).toBeUndefined()
})
