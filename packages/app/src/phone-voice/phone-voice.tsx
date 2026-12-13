import { Button } from "@opencode/ui/button"
import { Icon } from "@opencode/ui/icon"
import { Loader } from "@opencode/ui/loader"
import { Switch } from "@opencode/ui/switch"
import { createStore } from "solid-js/store"
import { createEffect, createMemo, createSignal, For, Show, onCleanup, onMount } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { phoneHub } from "@/runtime/platform/phone-hub"
import { usePlatform } from "@/runtime/platform/platform"
import { relayDictation } from "./relay"
import { localDictation } from "./local"
import { transcript, speechErrorMessageKey, transitionVoice, voiceCapture, voiceText, type VoiceState } from "./machine"
import "./phone-voice.css"

export interface PhoneVoiceProps {
  context: string
  onClose: () => void
  onInsert: (result: VoiceReview, proofread: boolean) => void
}

export type VoiceReview = Extract<VoiceState, { status: "review" }>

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
  const platform = usePlatform()
  const local = platform.platform === "desktop" && platform.os === "windows"

  const [state, setState] = createSignal<VoiceState>({ status: "idle" })
  const status = createMemo(() => state().status)
  const capture = createMemo(() => voiceCapture(state()))

  const error = () => {
    const current = state()

    return current.status === "error" && current.message
  }

  let recognition: Pick<SpeechRecognitionLike, "stop" | "abort"> | undefined
  let wave: HTMLDivElement | undefined
  let preview: HTMLParagraphElement | undefined

  createEffect(() => {
    const current = capture()

    if (!current || current.reading) return

    const frame = requestAnimationFrame(() => {
      if (preview) preview.scrollTop = preview.scrollHeight
    })

    onCleanup(() => cancelAnimationFrame(frame))
  })

  function dispatch(event: Parameters<typeof transitionVoice>[1]) {
    const before = state()
    const next = setState((current) => transitionVoice(current, event))

    if (before !== next && next.status === "review") props.onInsert(next, event.type === "finished" && readEnabled())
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

  function complete() {
    release()
    dispatch({ type: "finished", empty: language.t("phoneVoice.error.noSpeech") })
  }

  function start() {
    dispatch({ type: "connect" })

    if (local) {
      if (!platform.transcribeVoice || !navigator.mediaDevices?.getUserMedia || !window.AudioContext)
        return failed("audio-capture")

      try {
        recognition = localDictation(platform.transcribeVoice, {
          ready: () => dispatch({ type: "started" }),
          result: (text) => {
            dispatch({ type: "result", tokens: [], interim: text })
            complete()
          },
          error: failed,
        })
      } catch {
        failed("audio-capture")
      }

      return
    }

    if (phoneHub) {
      if (!navigator.mediaDevices?.getUserMedia || !window.AudioContext) return failed("audio-capture")

      try {
        recognition = relayDictation({
          ready: () => dispatch({ type: "started" }),
          level: (value) => wave?.style.setProperty("--voice-level", String(value)),
          result: (text, final) => {
            if (text.trim()) dispatch({ type: "result", tokens: [], interim: text })

            if (final) complete()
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
      const duration = { connecting: 12_000, listening: 180_000, finishing: local ? 50_000 : 5_000 }

      const timer = setTimeout(() => {
        if (phase === "connecting") return failed(local ? "generic" : "network")

        if (phase === "listening") return finish()
        failed(local ? "generic" : "network")
      }, duration[phase])

      onCleanup(() => clearTimeout(timer))
    }
  })

  onMount(start)
  onCleanup(release)

  return (
    <section class="phone-voice" aria-label={language.t("phoneVoice.input")}>
      <Show when={status() === "connecting" || capture()}>
        <p
          ref={preview}
          class="phone-voice-transcript"
          data-scrollable
          aria-live="polite"
          onScroll={(event) => {
            const el = event.currentTarget
            dispatch({ type: "scroll", atEnd: el.scrollHeight - el.clientHeight - el.scrollTop <= 2 })
          }}
        >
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

export function VoiceCorrections(props: { result: VoiceReview; onChange: (result: VoiceReview) => void }) {
  const language = useLanguage()

  return (
    <div
      class="phone-voice-corrections"
      data-scrollable
      aria-label={language.t("phoneVoice.correctionHint")}
      role="group"
    >
      <For each={props.result.tokens}>
        {(token, index) => (
          <Show when={token.corrected && !token.reverted}>
            <button
              class="phone-voice-correction"
              type="button"
              aria-label={language.t("phoneVoice.revert", { corrected: token.text, original: token.raw })}
              onClick={() => {
                const next = transitionVoice(props.result, { type: "revert", index: index() })

                if (next.status === "review") props.onChange(next)
              }}
            >
              <Icon name="outline-undo" size="small" />
              <bdi>{token.raw}</bdi>
              <Icon name="arrow-right" size="small" />
              <bdi>{token.text}</bdi>
            </button>
          </Show>
        )}
      </For>
    </div>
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
