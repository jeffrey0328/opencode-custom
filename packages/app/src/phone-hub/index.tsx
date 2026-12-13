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
import { Schema } from "effect"
import { Button } from "@opencode/ui/button"
import { Icon } from "@opencode/ui/icon"
import { useLanguage } from "@/runtime/i18n/language"
import { appName } from "@/runtime/platform/brand"
import { BrandSplash } from "@/runtime/platform/brand-splash"
import icon from "../../../desktop/icons/prod/64x64.png"
import type { ServerConnection } from "@/runtime/server/registry"
import { transition, type Mode } from "./machine"
import { pairCode, relayBase } from "./paths"
import "@/shell/mobile-theme.css"
import "@/settings/phone-settings.css"

const Devices = Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String, online: Schema.Boolean }))

const base = () => new URL(import.meta.env.BASE_URL, document.baseURI)

const endpoint = (path: string) => new URL(`${relayBase(import.meta.env.BASE_URL)}hub/${path}`, document.baseURI)

const Hub = createContext<ReturnType<typeof createHub>>()

function createHub() {
  const [devices, setDevices] = createSignal<typeof Devices.Type>([])
  const [mode, setMode] = createSignal<Mode>({ type: "idle" })
  const [offline, setOffline] = createSignal(false)
  const dispatch = (event: Parameters<typeof transition>[1]) => setMode((state) => transition(state, event))
  let request: AbortController | undefined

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

    const next = dispatch("code" in input ? { type: "pair" } : { type: "remove", id: input.id })

    if (next.type !== "saving") return

    request?.abort()
    const signal = AbortSignal.timeout(10000)

    const result = await (
      "code" in input
        ? fetch(endpoint("pair"), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ code: input.code }),
            signal,
          })
        : fetch(endpoint(`devices/${encodeURIComponent(input.id)}`), { method: "DELETE", signal })
    ).catch(() => undefined)

    if (result?.status !== 204) return dispatch({ type: "failed" })

    // Refreshing the server list remounts the app, including the pairing screen.
    if ("code" in input) input.onPaired?.()

    if ("id" in input) setDevices((list) => list.filter((device) => device.id !== input.id))

    await refresh()
    dispatch({ type: "saved" })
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
      if (mode().type !== "saving" && !document.hidden) void refresh()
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
      <HubError />
      <p class="phone-hub-hint">{language.t("server.connect.description.pairing")}</p>
    </section>
  )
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

    return mode?.type === "error" && language.t(mode.key)
  }

  return <Show when={error()}>{(message) => <p role="alert">{message()}</p>}</Show>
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
