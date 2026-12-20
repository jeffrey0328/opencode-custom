import { expect, test } from "bun:test"
import type { ProviderConnectMethod } from "@/providers/connect/machine"
import {
  createPresetSetupState,
  presetSetupChoices,
  selectPresetSetupView,
  transitionPresetSetup,
  type PresetSetupEvent,
  type PresetSetupState,
} from "./preset-form-machine"

const key: ProviderConnectMethod = { type: "key", label: "API key" }

const chatgpt: ProviderConnectMethod = { type: "oauth", id: "chatgpt-token-sharing", label: "Sign in with ChatGPT" }

const legacyBrowser: ProviderConnectMethod = { type: "oauth", id: "chatgpt-browser", label: "Codex browser (legacy)" }

const legacyHeadless: ProviderConnectMethod = {
  type: "oauth",
  id: "chatgpt-headless",
  label: "Codex device code (legacy)",
}

const copilot: ProviderConnectMethod = { type: "oauth", id: "device", label: "Sign in with GitHub" }

const claude: ProviderConnectMethod = {
  type: "external",
  id: "claude-login",
  label: "Claude Code login (claude auth login)",
}

function replay(events: PresetSetupEvent[], from: PresetSetupState) {
  return events.reduce((state, event) => transitionPresetSetup(state, event), from)
}

test("a single method starts directly and several methods wait for a choice", () => {
  expect(createPresetSetupState([key])).toMatchObject({ status: "key" })
  expect(createPresetSetupState([copilot])).toEqual({ status: "sign-in", methods: [copilot], index: 0 })
  expect(createPresetSetupState([claude])).toEqual({ status: "sign-in", methods: [claude], index: 0 })
  expect(createPresetSetupState([copilot, key])).toMatchObject({ status: "choosing" })

  const empty = createPresetSetupState([])
  expect(empty).toMatchObject({ status: "choosing" })
  expect(selectPresetSetupView(empty)).toMatchObject({ choices: [], primary: [], legacy: [] })
})

test("OpenAI offers Sign in with ChatGPT and API key before its legacy sign-ins", () => {
  const methods = [legacyBrowser, legacyHeadless, chatgpt, key]
  const choices = presetSetupChoices(methods)

  expect(choices.map((choice) => ({ kind: choice.kind, index: choice.index, label: choice.method.label }))).toEqual([
    { kind: "login", index: 2, label: "Sign in with ChatGPT" },
    { kind: "key", index: 3, label: "API key" },
    { kind: "legacy", index: 0, label: "Codex browser (legacy)" },
    { kind: "legacy", index: 1, label: "Codex device code (legacy)" },
  ])

  const view = selectPresetSetupView(createPresetSetupState(methods))
  expect(view.primary.map((choice) => choice.method.label)).toEqual(["Sign in with ChatGPT", "API key"])
  expect(view.legacy.map((choice) => choice.method.label)).toEqual([
    "Codex browser (legacy)",
    "Codex device code (legacy)",
  ])
})

test("selecting a method moves to its setup and Back returns to the choices", () => {
  const methods = [legacyBrowser, chatgpt, key]
  const choosing = createPresetSetupState(methods)

  const signIn = transitionPresetSetup(choosing, { type: "method.selected", index: 1 })
  expect(signIn).toEqual({ status: "sign-in", methods, index: 1 })
  expect(selectPresetSetupView(signIn)).toMatchObject({
    status: "sign-in",
    method: chatgpt,
    methodIndex: 1,
    canGoBack: true,
  })

  expect(transitionPresetSetup(signIn, { type: "method.selected", index: 2 })).toBe(signIn)
  expect(transitionPresetSetup(signIn, { type: "connected" })).toEqual({ status: "done" })

  const back = transitionPresetSetup(signIn, { type: "back" })
  expect(back).toEqual({ status: "choosing", methods })
  expect(selectPresetSetupView(back).primary.map((choice) => choice.kind)).toEqual(["login", "key"])

  const keyState = transitionPresetSetup(back, { type: "method.selected", index: 2 })
  expect(keyState).toEqual({ status: "key", methods })
  expect(transitionPresetSetup(keyState, { type: "back" })).toEqual({ status: "choosing", methods })
  expect(transitionPresetSetup(keyState, { type: "connected" })).toBe(keyState)
  expect(transitionPresetSetup(back, { type: "method.selected", index: 9 })).toBe(back)
})

test("a single method stays put on Back, and a completed sign-in finishes once", () => {
  const signIn = createPresetSetupState([copilot])
  expect(transitionPresetSetup(signIn, { type: "back" })).toBe(signIn)
  expect(selectPresetSetupView(signIn)).toMatchObject({ canGoBack: false, method: copilot })

  const done = replay([{ type: "connected" }, { type: "back" }, { type: "connected" }], signIn)
  expect(done).toEqual({ status: "done" })
  expect(selectPresetSetupView(done)).toMatchObject({ status: "done", method: undefined, canGoBack: false })
})

test("Google preset offers Google AI Ultra sign-in, API key, and environment variable choices", () => {
  const googleUltra = {
    type: "oauth" as const,
    id: "google",
    label: "Sign in with Google (AI Ultra)",
    integrationID: "google-ai-plan",
  }

  const googleEnv = { type: "env" as const, names: ["GEMINI_API_KEY", "GOOGLE_GENERATIVE_AI_API_KEY"] }
  const methods = [googleUltra, key, googleEnv]

  const choosing = createPresetSetupState(methods)
  expect(choosing.status).toBe("choosing")
  expect(selectPresetSetupView(choosing).primary.map((choice) => choice.kind)).toEqual(["login", "key", "env"])

  const envState = transitionPresetSetup(choosing, { type: "method.selected", index: 2 })
  expect(envState).toEqual({ status: "env", methods })
  expect(selectPresetSetupView(envState)).toMatchObject({ status: "env", canGoBack: true })
  expect(transitionPresetSetup(envState, { type: "back" })).toEqual({ status: "choosing", methods })

  const signInState = transitionPresetSetup(choosing, { type: "method.selected", index: 0 })
  expect(selectPresetSetupView(signInState)).toMatchObject({
    status: "sign-in",
    method: googleUltra,
    canGoBack: true,
  })
})
