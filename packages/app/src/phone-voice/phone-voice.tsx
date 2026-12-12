import { Button } from "@opencode/ui/button"
import { Icon } from "@opencode/ui/icon"
import { Switch } from "@opencode/ui/switch"
import { createStore } from "solid-js/store"
import { For, Show, onCleanup, onMount } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { transcript, speechErrorMessageKey, transitionVoice, voiceText, type VoiceState } from "./machine"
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
  const [store, setStore] = createStore<{ state: VoiceState }>({ state: { status: "idle" } })
  let recognition: SpeechRecognitionLike | undefined

  function dispatch(event: Parameters<typeof transitionVoice>[1]) {
    setStore("state", transitionVoice(store.state, event))
  }

  function stop() {
    const current = recognition

    recognition = undefined
    current?.abort()
    dispatch({ type: "reset" })
  }

  function start() {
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

      dispatch({ type: "failed", message: language.t(speechErrorMessageKey(event.error)) })
    }

    instance.onend = () => {
      if (recognition !== instance) return

      if (store.state.status === "listening") {
        if (voiceText(store.state.tokens).trim()) dispatch({ type: "finished" })
        else dispatch({ type: "failed", message: language.t("phoneVoice.error.noSpeech") })
      }

      recognition = undefined
    }

    try {
      instance.start()
    } catch {
      recognition = undefined
      dispatch({ type: "failed", message: language.t("phoneVoice.error.generic") })
    }
  }

  function finish() {
    recognition?.stop()
  }

  function submit(send: boolean) {
    if (store.state.status !== "review") return
    const text = voiceText(store.state.tokens).trim()

    if (text) (send ? props.onSend : props.onInsert)(text)
    stop()
  }

  onMount(start)
  onCleanup(stop)

  return (
    <section class="phone-voice" aria-label={language.t("phoneVoice.input")}>
      <Show when={store.state.status === "idle"}>
        <p class="phone-voice-hint">{language.t("phoneVoice.startHint")}</p>
        <Button onClick={start} aria-label={language.t("phoneVoice.start")}>
          <Icon name="outline-audio" />
          {language.t("phoneVoice.start")}
        </Button>
      </Show>
      <Show when={store.state.status === "listening"}>
        <p class="phone-voice-transcript" aria-live="polite">
          {store.state.status === "listening" && `${voiceText(store.state.tokens)}${store.state.interim}`}
          <span class="phone-voice-caret" />
        </p>
        <div class="phone-voice-wave" aria-hidden="true">
          <For each={Array.from({ length: 28 }, (_, index) => index)}>
            {(index) => <i style={{ "animation-delay": `${index * 0.07}s` }} />}
          </For>
        </div>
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
            aria-label={language.t("phoneVoice.finish")}
          >
            <Icon name="check" />
          </button>
        </div>
      </Show>
      <Show when={store.state.status === "review"}>
        <p class="phone-voice-transcript" aria-label={language.t("phoneVoice.result")}>
          {store.state.status === "review" && (
            <For each={store.state.tokens}>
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
          )}
        </p>
        <p class="phone-voice-help">{language.t("phoneVoice.correctionHint")}</p>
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
      <Show when={store.state.status === "error"}>
        <p class="phone-voice-error">{store.state.status === "error" && store.state.message}</p>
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
