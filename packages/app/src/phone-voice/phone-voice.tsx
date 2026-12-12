import { Button } from "@opencode/ui/button"
import { Icon } from "@opencode/ui/icon"
import { Loader } from "@opencode/ui/loader"
import { Switch } from "@opencode/ui/switch"
import { createStore } from "solid-js/store"
import { createEffect, createMemo, createSignal, For, Show, onCleanup, onMount } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { phoneHub } from "@/runtime/platform/phone-hub"
import { relayDictation } from "./relay"
import { transcript, speechErrorMessageKey, transitionVoice, voiceCapture, voiceText, type VoiceState } from "./machine"
import "./phone-voice.css"

export interface PhoneVoiceProps {
  context: string
  onClose: () => void
  onInsert: (text: string) => void
  onSend: (text: string) => void
}

type SpeechAlternative = { transcript: string }

type SpeechResult = { isFinal: boolean; length: number; [index: number]: SpeechAlternative }

type SpeechResultEvent = { resultIndex: number; results: ArrayLike<SpeechResult> }

type SpeechErrorEvent = { error: string }

type SpeechRecognitionLike = {
  lang: string
  interimResults: boolean
  maxAlternatives: number
  onresult: ((event: SpeechResultEvent) => void) | null
  onerror: ((event: SpeechErrorEvent) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}

type SpeechWindow = Window & {
  SpeechRecognition?: new () => SpeechRecognitionLike
  webkitSpeechRecognition?: new () => SpeechRecognitionLike
}

export function PhoneVoice(props: PhoneVoiceProps) {
  const language = useLanguage()
  const [state, setState] = createSignal<VoiceState>({ status: "idle" })
  const status = createMemo(() => state().status)
  const capture = createMemo(() => voiceCapture(state()))

  const reviewTokens = createMemo(() => {
    const current = state()

    return current.status === "review" ? current.tokens : []
  })

  const error = () => {
    const current = state()

    return current.status === "error" && current.message
  }

  let recognition: Pick<SpeechRecognitionLike, "stop" | "abort"> | undefined
  let wave: HTMLDivElement | undefined

  function dispatch(event: Parameters<typeof transitionVoice>[1]) {
    setState((current) => transitionVoice(current, event))
  }

  function release() {
    const current = recognition

    recognition = undefined
    current?.abort()
  }

  function failed(reason: string) {
    release()
    dispatch({ type: "failed", message: language.t(speechErrorMessageKey(reason)) })
  }

  function complete(empty = language.t("phoneVoice.error.noSpeech")) {
    release()
    dispatch({ type: "finished", empty })
  }

  function start() {
    dispatch({ type: "connect" })

    if (phoneHub) {
      if (!navigator.mediaDevices?.getUserMedia || !window.AudioContext) return failed("audio-capture")

      try {
        recognition = relayDictation({
          ready: () => dispatch({ type: "started" }),
          level: (value) => wave?.style.setProperty("--voice-level", String(value)),
          result: (text, final) => {
            if (!final) return dispatch({ type: "result", tokens: [], interim: text })

            if (text) {
              const previous = capture()?.interim
              const choices = previous && previous.length === text.length ? [previous] : []
              const tokens = transcript(text, choices, props.context, readEnabled())
              dispatch({ type: "result", tokens, interim: "" })
            }

            complete()
          },
          error: failed,
        })
      } catch {
        failed("audio-capture")
      }

      return
    }

    // SAFETY: Chromium exposes these optional browser-native constructors on the window object.
    const Speech = (window as SpeechWindow).SpeechRecognition ?? (window as SpeechWindow).webkitSpeechRecognition

    if (!Speech) {
      dispatch({ type: "failed", message: language.t("phoneVoice.unsupported") })

      return
    }

    const instance = new Speech()
    recognition = instance
    dispatch({ type: "started" })
    instance.lang = "zh-CN"
    instance.interimResults = true
    instance.maxAlternatives = 5
    instance.onresult = (event) => {
      if (recognition !== instance) return

      const tokens = Array.from({ length: event.results.length }, (_, index) => event.results[index])
        .filter((result) => result.isFinal)
        .flatMap((result) => {
          const raw = result[0]?.transcript ?? ""

          if (!raw) return []

          return transcript(
            raw,
            Array.from({ length: result.length }, (_, alternative) => result[alternative]?.transcript ?? ""),
            props.context,
            readEnabled(),
          )
        })

      const interim = Array.from({ length: event.results.length }, (_, index) => event.results[index])
        .filter((result) => !result.isFinal)
        .map((result) => result[0]?.transcript ?? "")
        .join("")

      dispatch({ type: "result", tokens, interim })
    }

    instance.onerror = (event) => {
      if (recognition !== instance) return

      failed(event.error)
    }

    instance.onend = () => {
      if (recognition !== instance) return

      complete()
    }

    try {
      instance.start()
    } catch {
      recognition = undefined
      dispatch({ type: "failed", message: language.t("phoneVoice.error.generic") })
    }
  }

  function finish() {
    if (status() !== "listening") return
    dispatch({ type: "finish" })
    recognition?.stop()
  }

  createEffect(() => {
    const phase = status()

    if (phase === "connecting" || phase === "listening" || phase === "finishing") {
      const duration = { connecting: 12_000, listening: 180_000, finishing: 5_000 }

      const timer = setTimeout(() => {
        if (phase === "connecting") return failed("network")

        if (phase === "listening") return finish()
        complete(language.t("phoneVoice.error.network"))
      }, duration[phase])

      onCleanup(() => clearTimeout(timer))
    }
  })

  function submit(send: boolean) {
    const current = state()

    if (current.status !== "review") return
    const text = voiceText(current.tokens).trim()

    if (text) (send ? props.onSend : props.onInsert)(text)
  }

  onMount(start)
  onCleanup(release)

  return (
    <section class="phone-voice" aria-label={language.t("phoneVoice.input")}>
      <Show when={status() === "connecting" || capture()}>
        <p class="phone-voice-transcript" data-scrollable aria-live="polite">
          {voiceText(capture()?.tokens ?? [])}
          {capture()?.interim}
          <span class="phone-voice-caret" />
        </p>
        <Show when={status() === "listening"} fallback={<Loader class="size-6 self-center" />}>
          <div ref={wave} class="phone-voice-wave" data-live={phoneHub} aria-hidden="true">
            <For each={Array.from({ length: 28 }, (_, index) => index)}>
              {(index) => (
                <i style={{ "animation-delay": `${index * 0.07}s`, "--bar-height": `${10 + ((index * 7) % 21)}px` }} />
              )}
            </For>
          </div>
        </Show>
        <div class="phone-voice-actions">
          <button
            class="phone-voice-button"
            type="button"
            onClick={props.onClose}
            aria-label={language.t("phoneVoice.cancel")}
          >
            <Icon name="close" />
          </button>
          <button
            class="phone-voice-button phone-voice-button-primary"
            type="button"
            onClick={finish}
            disabled={status() !== "listening"}
            aria-label={language.t("phoneVoice.finish")}
          >
            <Icon name="check" />
          </button>
        </div>
      </Show>
      <Show when={status() === "review"}>
        <p class="phone-voice-transcript" data-scrollable aria-label={language.t("phoneVoice.result")}>
          <For each={reviewTokens()}>
            {(token, index) =>
              token.corrected && !token.reverted ? (
                <button
                  class="phone-voice-correction"
                  type="button"
                  aria-label={language.t("phoneVoice.revert", { corrected: token.text, original: token.raw })}
                  onClick={() => dispatch({ type: "revert", index: index() })}
                >
                  {token.text}
                </button>
              ) : (
                <span>{token.text}</span>
              )
            }
          </For>
        </p>
        <Show when={reviewTokens().some((token) => token.corrected && !token.reverted)}>
          <p class="phone-voice-help">{language.t("phoneVoice.correctionHint")}</p>
        </Show>
        <div class="phone-voice-actions phone-voice-review-actions">
          <button
            class="phone-voice-button"
            type="button"
            onClick={props.onClose}
            aria-label={language.t("phoneVoice.discard")}
          >
            <Icon name="close" />
          </button>
          <button
            class="phone-voice-button"
            type="button"
            onClick={() => submit(false)}
            aria-label={language.t("phoneVoice.insert")}
          >
            <Icon name="edit" />
          </button>
          <button
            class="phone-voice-button phone-voice-button-primary"
            type="button"
            onClick={() => submit(true)}
            aria-label={language.t("phoneVoice.send")}
          >
            <Icon name="arrow-up" />
          </button>
        </div>
      </Show>
      <Show when={error()}>
        <p class="phone-voice-error">{error()}</p>
        <div class="phone-voice-actions">
          <Button variant="neutral" onClick={props.onClose}>
            {language.t("phoneVoice.close")}
          </Button>
          <Button variant="contrast" onClick={start}>
            {language.t("phoneVoice.retry")}
          </Button>
        </div>
      </Show>
    </section>
  )
}

const FIX_KEY = "opencode-phone-voice-correction"

export function VoiceSettings() {
  const language = useLanguage()
  const [store, setStore] = createStore({ enabled: readEnabled() })

  return (
    <div class="phone-voice-setting">
      <div>
        <strong>{language.t("phoneVoice.settings.title")}</strong>
        <p>{language.t("phoneVoice.settings.description")}</p>
      </div>
      <Switch
        checked={store.enabled}
        onChange={(enabled) => {
          setStore("enabled", enabled)

          try {
            localStorage.setItem(FIX_KEY, String(enabled))
          } catch {}
        }}
        aria-label={language.t("phoneVoice.settings.title")}
      />
    </div>
  )
}

function readEnabled() {
  try {
    return localStorage.getItem(FIX_KEY) !== "false"
  } catch {
    return true
  }
}
