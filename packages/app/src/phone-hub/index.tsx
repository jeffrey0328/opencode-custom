import {
  createContext,
  createEffect,
  createMemo,
  createSignal,
  For,
  onCleanup,
  onMount,
  Show,
  useContext,
  type JSX,
} from "solid-js"
import { Option, Schema } from "effect"
import { Button } from "@opencode/ui/button"
import { Icon } from "@opencode/ui/icon"
import { Loader } from "@opencode/ui/loader"
import { useLanguage } from "@/runtime/i18n/language"
import { appName } from "@/runtime/platform/brand"
import { BrandSplash } from "@/runtime/platform/brand-splash"
import { ToastRegion } from "@/shell/notifications/toast"
import icon from "../../../desktop/icons/prod/64x64.png"
import type { ServerConnection } from "@/runtime/server/registry"
import { transition, type Mode } from "./machine"
import { deviceName, pairCode, relayBase } from "./paths"
import "@/shell/mobile-theme.css"
import "@/settings/phone-settings.css"

const Devices = Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String, online: Schema.Boolean }))

// The hub's 202 names the held request and its approval window; a 410 names why the request ended.
const Accepted = Schema.Struct({ id: Schema.String, expires_in: Schema.Number })

const Ended = Schema.Struct({ error: Schema.String })

const base = () => new URL(import.meta.env.BASE_URL, document.baseURI)

const endpoint = (path: string) => new URL(`${relayBase(import.meta.env.BASE_URL)}hub/${path}`, document.baseURI)

const Hub = createContext<ReturnType<typeof createHub>>()

type HubValue = ReturnType<typeof createHub>

function createHub() {
  const [devices, setDevices] = createSignal<typeof Devices.Type>([])
  const [mode, setMode] = createSignal<Mode>({ type: "idle" })
  const [offline, setOffline] = createSignal(false)
  const dispatch = (event: Parameters<typeof transition>[1]) => setMode((state) => transition(state, event))
  let request: AbortController | undefined
  let waiting: AbortController | undefined

  async function refresh() {
    request?.abort()
    const controller = new AbortController()
    request = controller

    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)])

    const list = await fetch(endpoint("devices"), { signal })
      .then(async (response) => (response.ok ? Schema.decodeUnknownSync(Devices)(await response.json()) : undefined))
      .catch(() => undefined)

    if (controller.signal.aborted) return

    setOffline(!list)

    if (list) setDevices(list)
  }

  async function save(input: { code: string; onPaired?: () => void } | { id: string }) {
    if (mode().type === "saving") return

    const next = dispatch("code" in input ? { type: "pair", code: input.code } : { type: "remove", id: input.id })

    if (next.type !== "saving") return

    request?.abort()
    const signal = AbortSignal.timeout(10000)

    const result = await (
      "code" in input
        ? fetch(endpoint("pair"), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ code: input.code, name: deviceName(navigator.userAgent), kind: "phone" }),
            signal,
          })
        : fetch(endpoint(`devices/${encodeURIComponent(input.id)}`), { method: "DELETE", signal })
    ).catch(() => undefined)

    if ("code" in input) {
      // An older relay grants the code at once; the current one holds it until the computer confirms.
      if (result?.status === 202) {
        const accepted = Schema.decodeUnknownOption(Accepted)(await result.json().catch(() => null))

        if (Option.isNone(accepted)) return dispatch({ type: "failed" })

        // A grace past the relay's window lets a decision made at the deadline still land.
        dispatch({
          type: "waiting",
          id: accepted.value.id,
          code: input.code,
          expiresAt: Date.now() + accepted.value.expires_in * 1000 + 15_000,
        })
        void wait(accepted.value.id, input.code, input.onPaired)

        return
      }

      if (result?.status === 403) return dispatch({ type: "invalid" })
    }

    if (result?.status !== 204) return dispatch({ type: "failed" })

    // Refreshing the server list remounts the app, including the pairing screen.
    if ("code" in input) input.onPaired?.()

    if ("id" in input) setDevices((list) => list.filter((device) => device.id !== input.id))

    await refresh()
    dispatch({ type: "saved" })
  }

  // The computer confirms the request while this polls: a bounded wait that ends in every outcome, never a spinner.
  async function wait(id: string, code: string, onPaired?: () => void) {
    const controller = new AbortController()
    waiting = controller
    let misses = 0

    while (mode().type === "waiting" && !controller.signal.aborted) {
      await new Promise<void>((resolve) => setTimeout(resolve, 1500))

      const current = mode()

      if (current.type !== "waiting" || controller.signal.aborted) return

      if (Date.now() >= current.expiresAt) return dispatch({ type: "lapsed" })

      const poll = await fetch(endpoint(`pair/${id}`), {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
      }).catch(() => undefined)

      if (controller.signal.aborted || mode().type !== "waiting") return

      if (!poll) {
        // One dropped request does not end the wait, but a network that stays lost does.
        if (++misses >= 3) return dispatch({ type: "failed" })

        continue
      }

      misses = 0

      if (poll.status === 204) {
        dispatch({ type: "approved" })

        if (mode().type !== "saving") return

        onPaired?.()
        await refresh()
        dispatch({ type: "saved" })

        return
      }

      if (poll.status === 410) {
        const ended = Schema.decodeUnknownOption(Ended)(await poll.json().catch(() => null))

        return dispatch(Option.isSome(ended) && ended.value.error === "rejected" ? { type: "declined" } : { type: "lapsed" })
      }

      if (poll.status === 404) return dispatch({ type: "lapsed" })
      // Anything else means the request still waits for the computer.
    }
  }

  function pair(value: string, onPaired?: () => void) {
    const code = pairCode(value, base())

    if (!code) return dispatch({ type: "invalid" })

    void save({ code, onPaired })
  }

  createEffect(() => {
    if (mode().type !== "confirm") return

    const timer = setTimeout(() => dispatch({ type: "cancel" }), 3000)

    onCleanup(() => clearTimeout(timer))
  })

  onMount(() => {
    const update = () => {
      if (mode().type !== "saving" && mode().type !== "waiting" && !document.hidden) void refresh()
    }

    const link = () => {
      if (!location.hash.startsWith("#pair=")) return update()

      const value = location.href

      history.replaceState(history.state, "", location.pathname + location.search)
      pair(value)
    }

    link()
    const timer = setInterval(update, 15000)

    window.addEventListener("hashchange", link)
    window.addEventListener("online", update)
    document.addEventListener("visibilitychange", update)
    onCleanup(() => {
      request?.abort()
      waiting?.abort()
      clearInterval(timer)
      window.removeEventListener("hashchange", link)
      window.removeEventListener("online", update)
      document.removeEventListener("visibilitychange", update)
    })
  })

  return { devices, mode, dispatch, offline, save, pair }
}

export function HubGate(props: { children: (servers: ServerConnection.Http[]) => JSX.Element }) {
  const hub = createHub()
  const language = useLanguage()

  const servers = createMemo<ServerConnection.Http[]>((previous) => {
    const next = hub.devices().map(
      (device): ServerConnection.Http => ({
        type: "http",
        http: { url: endpoint(`d/${device.id}`).href },
        displayName: device.name,
      }),
    )

    if (
      previous.length === next.length &&
      next.every(
        (server, index) =>
          previous[index].http.url === server.http.url && previous[index].displayName === server.displayName,
      )
    )
      return previous

    return next
  }, [])

  return (
    <Hub.Provider value={hub}>
      <PhoneSplash />
      <Show when={hub.offline()}>
        <div
          role="alert"
          class="fixed inset-x-0 top-0 z-50 bg-[var(--phone-primary)] p-3 text-center text-[var(--phone-warn)]"
        >
          {language.t("phoneHub.unreachable")}
        </div>
      </Show>
      <Show
        when={servers().length}
        fallback={
          <main class="flex h-dvh flex-col bg-[var(--phone-bg)] text-[var(--phone-fg)]">
            <ToastRegion />
            <h1 class="flex items-center gap-2 px-5 py-4 font-semibold">
              <img src={icon} width="28" height="28" alt="" />
              {appName}
              <span class="ms-auto font-normal">{language.t("phoneHub.pair")}</span>
            </h1>
            <HubPairing />
          </main>
        }
      >
        {props.children(servers())}
      </Show>
    </Hub.Provider>
  )
}

// The gate outlives pairings and server changes. Never wait for the device list to reveal the page.
function PhoneSplash() {
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)")
  const [visible, setVisible] = createSignal(!motion.matches)
  const dismiss = () => setVisible(false)

  createEffect(() => {
    if (!visible()) return
    document.addEventListener("pointerdown", dismiss, true)
    document.addEventListener("focusin", dismiss)
    motion.addEventListener("change", dismiss)
    onCleanup(() => {
      document.removeEventListener("pointerdown", dismiss, true)
      document.removeEventListener("focusin", dismiss)
      motion.removeEventListener("change", dismiss)
    })
  })

  return (
    <Show when={visible()}>
      <BrandSplash phone onFadeEnd={dismiss} />
    </Show>
  )
}

export function HubPairing(props: { onPaired?: () => void }) {
  const hub = useContext(Hub)
  const language = useLanguage()

  if (!hub) return null

  const [link, setLink] = createSignal("")
  const busy = () => hub.mode().type === "saving"

  const waiting = () => {
    const mode = hub.mode()

    return mode.type === "waiting" ? mode : undefined
  }

  onCleanup(() => hub.dispatch({ type: "cancel" }))

  const scan = (video: HTMLVideoElement) => {
    onMount(() => {
      const controller = new AbortController()

      onCleanup(() => controller.abort())
      void import("qr-scanner")
        .then(({ default: Scanner }) => {
          if (controller.signal.aborted) return

          const scanner = new Scanner(video, (result) => hub.pair(result.data, props.onPaired), {
            returnDetailedScanResult: true,
          })

          controller.signal.addEventListener("abort", () => scanner.destroy(), { once: true })

          return scanner.start()
        })
        .catch(() => {
          if (!controller.signal.aborted) hub.dispatch({ type: "camera" })
        })
    })
  }

  return (
    <section class="phone-hub-pairing" data-scrollable aria-label={language.t("phoneHub.pair")}>
      <Show
        when={waiting()}
        fallback={
          <>
            <Show
              when={hub.mode().type === "scanning"}
              fallback={
                <button
                  class="phone-hub-scan"
                  type="button"
                  aria-label={language.t("phoneHub.scan")}
                  disabled={busy()}
                  onClick={() => hub.dispatch({ type: "scan" })}
                >
                  <Icon name="phone-scan" class="size-11" />
                  <ScanFrame />
                </button>
              }
            >
              <div class="phone-hub-scan">
                <video
                  ref={scan}
                  muted
                  playsinline
                  aria-label={language.t("phoneHub.scan")}
                  class="absolute inset-0 size-full object-cover"
                />
                <ScanFrame />
              </div>
              <Button class="self-center" onClick={() => hub.dispatch({ type: "cancel" })}>
                {language.t("common.cancel")}
              </Button>
            </Show>
            <form
              class="phone-hub-link"
              onSubmit={(event) => {
                event.preventDefault()
                hub.pair(link(), props.onPaired)
                setLink("")
              }}
            >
              <Icon name="phone-link" class="size-5" />
              <input
                type="url"
                required
                autocomplete="off"
                aria-label={language.t("phoneHub.code")}
                placeholder={language.t("server.connect.link")}
                value={link()}
                onInput={(event) => setLink(event.currentTarget.value)}
              />
              <button type="submit" disabled={busy() || !link().trim()} aria-label={language.t("phoneHub.pair")}>
                <Icon name="phone-check" class="size-[22px]" />
              </button>
            </form>
          </>
        }
      >
        {(current) => <HubWaiting hub={hub} expiresAt={current().expiresAt} />}
      </Show>
      <HubError />
      <Show when={waiting() === undefined}>
        <p class="phone-hub-hint">{language.t("server.connect.description.pairing")}</p>
      </Show>
    </section>
  )
}

// The redemption waits for the computer's confirmation: a bounded countdown and a way out, never a lone spinner.
function HubWaiting(props: { hub: HubValue; expiresAt: number }) {
  const language = useLanguage()
  const [now, setNow] = createSignal(Date.now())
  const clock = setInterval(() => setNow(Date.now()), 1000)

  onCleanup(() => clearInterval(clock))

  return (
    <div class="phone-hub-waiting" role="status">
      <Loader class="size-6" />
      <p>{language.t("phoneHub.waiting")}</p>
      <p class="phone-hub-hint" role="timer" aria-live="off">
        {language.t("phoneHub.expiresIn", {
          time: countdown(Math.max(0, Math.ceil((props.expiresAt - now()) / 1000))),
        })}
      </p>
      <Button class="self-center" onClick={() => props.hub.dispatch({ type: "cancel" })}>
        {language.t("common.cancel")}
      </Button>
    </div>
  )
}

function countdown(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
}

function ScanFrame() {
  return (
    <span class="phone-scan-frame" aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
    </span>
  )
}

function HubError() {
  const hub = useContext(Hub)
  const language = useLanguage()

  const error = () => {
    const mode = hub?.mode()

    return mode?.type === "error" ? mode : undefined
  }

  return (
    <Show when={error()}>
      {(current) => (
        <>
          <p role="alert">{language.t(current().key)}</p>
          {/* A pairing failure keeps its code: retry asks the computer again inside the invitation's lifetime. */}
          <Show when={current().code}>
            {(code) => (
              <div class="phone-hub-error-actions">
                <Button variant="contrast" onClick={() => void hub?.save({ code: code() })}>
                  {language.t("common.retry")}
                </Button>
                <Button variant="ghost" onClick={() => hub?.dispatch({ type: "cancel" })}>
                  {language.t("common.cancel")}
                </Button>
              </div>
            )}
          </Show>
        </>
      )}
    </Show>
  )
}

export function HubDevices(props: { onAdd: () => void }) {
  const hub = useContext(Hub)
  const language = useLanguage()

  if (!hub) return null

  const [selected, setSelected] = createSignal<string>()
  const busy = () => hub.mode().type === "saving"

  const confirm = (id: string) => {
    const mode = hub.mode()

    return mode.type === "confirm" && mode.id === id
  }

  return (
    <section class="phone-hub">
      <div class="phone-hub-heading">
        <span>{language.t("settings.phone.devices")}</span>
        <button type="button" aria-label={language.t("phoneHub.scan")} onClick={props.onAdd}>
          <Icon name="phone-scan" class="size-6" />
        </button>
      </div>
      <div class="phone-hub-list" data-focus-scope>
        <For each={hub.devices()}>
          {(device) => (
            <button type="button" class="phone-hub-row" onClick={() => setSelected(device.id)}>
              <span class="phone-hub-device-icon">
                <Icon name="phone-monitor" class="size-[22px]" />
                <i classList={{ online: device.online }} />
              </span>
              <span class="min-w-0 flex-1 truncate">
                <b>{device.name}</b>
                <small>{language.t(device.online ? "phoneHub.online" : "phoneHub.offline")}</small>
              </span>
              <Icon name="phone-chevron-right" class="size-[18px] text-[var(--phone-muted)] rtl:rotate-180" />
            </button>
          )}
        </For>
      </div>
      <Show when={hub.devices().find((device) => device.id === selected())}>
        {(device) => (
          <div class="phone-hub-overlay">
            <button
              class="phone-hub-scrim"
              aria-label={language.t("common.cancel")}
              onClick={() => {
                hub.dispatch({ type: "cancel" })
                setSelected(undefined)
              }}
            />
            <div class="phone-hub-sheet" role="dialog" aria-label={device().name}>
              <div class="phone-hub-grab" />
              <div class="phone-hub-detail">
                <Icon name="phone-monitor" class="size-[26px]" />
                <span>
                  <b>{device().name}</b>
                  <small>{language.t(device().online ? "phoneHub.online" : "phoneHub.offline")}</small>
                </span>
              </div>
              <button class="phone-hub-remove" disabled={busy()} onClick={() => void hub.save({ id: device().id })}>
                <Icon name="phone-trash" class="size-[22px]" />
                {language.t(confirm(device().id) ? "phoneHub.confirmRemove" : "phoneHub.remove")}
              </button>
            </div>
          </div>
        )}
      </Show>
      <HubError />
    </section>
  )
}
