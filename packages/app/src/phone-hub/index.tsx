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
import { DeviceNames, PhoneName, defaultPhoneName, nameFor, withName, withoutName } from "./names"
import { pairCode, relayBase } from "./paths"
import { Persist, persisted } from "@/runtime/persistence/storage"
import { reconcile } from "solid-js/store"
import "@/shell/mobile-theme.css"
import "@/settings/phone-settings.css"

const Devices = Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String, online: Schema.Boolean }))

// The hub's 202 names the held request and its approval window; a 410 names why the request ended.
const Accepted = Schema.Struct({ id: Schema.String, expires_in: Schema.Number })

const Ended = Schema.Struct({ error: Schema.String })

const base = () => new URL(import.meta.env.BASE_URL, document.baseURI)

// Client Hints exist only on Chromium-based browsers; this names the part the app reads.
type UserAgentData = { getHighEntropyValues(hints: string[]): Promise<{ model?: string }> }

const endpoint = (path: string) => new URL(`${relayBase(import.meta.env.BASE_URL)}hub/${path}`, document.baseURI)

const Hub = createContext<ReturnType<typeof createHub>>()

type HubValue = ReturnType<typeof createHub>

function createHub() {
  const [devices, setDevices] = createSignal<typeof Devices.Type>([])
  const [mode, setMode] = createSignal<Mode>({ type: "idle" })
  const [offline, setOffline] = createSignal(false)
  const [names, setNames] = persisted(Persist.global("phone-device-names"), DeviceNames, {})
  // The computer whose name the phone is asking for. A new pairing asks with 跳过; rename asks with 取消 instead.
  const [naming, setNaming] = createSignal<{ id: string; rename: boolean }>()
  const [self, setSelf] = persisted(Persist.global("phone-self-name"), PhoneName, { name: "" })
  // The browser's device model, when it gives one on a secure origin; it is the default name of this phone.
  const [model, setModel] = createSignal<string>()
  const defaultName = () => defaultPhoneName(model(), navigator.userAgent)
  const dispatch = (event: Parameters<typeof transition>[1]) => setMode((state) => transition(state, event))
  const label = (device: { id: string; name: string }) => nameFor(names, device)

  const nameDevice = (device: { id: string; name: string }, value: string) =>
    setNames(reconcile(withName(names, device, value)))

  // A computer that was not in the list before this pairing is the one the phone just paired.
  const askName = (known: ReadonlySet<string>) => {
    const added = devices().find((device) => !known.has(device.id))

    if (added) setNaming({ id: added.id, rename: false })
  }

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

  async function save(input: { code: string; name: string; onPaired?: () => void } | { id: string }) {
    if (mode().type === "saving") return

    const next = dispatch(
      "code" in input ? { type: "pair", code: input.code, named: true } : { type: "remove", id: input.id },
    )

    if (next.type !== "saving") return

    const known = new Set(devices().map((device) => device.id))
    request?.abort()
    const signal = AbortSignal.timeout(10000)

    const result = await (
      "code" in input
        ? fetch(endpoint("pair"), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ code: input.code, name: input.name, kind: "phone" }),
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
        void wait(accepted.value.id, input.code, known, input.onPaired)

        return
      }

      if (result?.status === 403) return dispatch({ type: "invalid" })
    }

    if (result?.status !== 204) return dispatch({ type: "failed" })

    // Refreshing the server list remounts the app, including the pairing screen.
    if ("code" in input) input.onPaired?.()

    if ("id" in input) {
      setDevices((list) => list.filter((device) => device.id !== input.id))
      setNames(reconcile(withoutName(names, input.id)))
    }

    await refresh()

    if ("code" in input) askName(known)
    dispatch({ type: "saved" })
  }

  // The computer confirms the request while this polls: a bounded wait that ends in every outcome, never a spinner.
  async function wait(id: string, code: string, known: ReadonlySet<string>, onPaired?: () => void) {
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
        askName(known)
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

  // The callback of a pairing that waits for the phone's name; cancelling drops it with the pairing.
  let phoneNamePaired: (() => void) | undefined

  function pair(value: string, onPaired?: () => void) {
    const code = pairCode(value, base())

    if (!code) return dispatch({ type: "invalid" })

    if (self.name) return void save({ code, name: self.name, onPaired })

    phoneNamePaired = onPaired
    dispatch({ type: "pair", code, named: false })
  }

  // A blank name, which is what skipping and tapping outside send, stores the default: the phone does not ask again.
  function namePhone(value: string) {
    const current = mode()

    if (current.type !== "naming") return

    const name = value.trim() || defaultName()
    const onPaired = phoneNamePaired

    phoneNamePaired = undefined
    setSelf({ name })
    void save({ code: current.code, name, onPaired })
  }

  function cancelPhoneName() {
    phoneNamePaired = undefined
    dispatch({ type: "cancel" })
  }

  function retry(code: string) {
    void save({ code, name: self.name || defaultName() })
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

    // SAFETY: the object exists only in Chromium; this reads just `getHighEntropyValues`, which the check below requires to be present.
    const agent = navigator.userAgentData as UserAgentData | undefined

    if (window.isSecureContext && agent)
      void agent.getHighEntropyValues(["model"]).then((values) => setModel(values.model), () => undefined)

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

  return {
    devices,
    mode,
    dispatch,
    offline,
    save,
    pair,
    label,
    naming,
    setNaming,
    nameDevice,
    defaultName,
    namePhone,
    cancelPhoneName,
    retry,
  }
}

export function HubGate(props: { children: (servers: ServerConnection.Http[]) => JSX.Element }) {
  const hub = createHub()
  const language = useLanguage()

  const servers = createMemo<ServerConnection.Http[]>((previous) => {
    const next = hub.devices().map(
      (device): ServerConnection.Http => ({
        type: "http",
        http: { url: endpoint(`d/${device.id}`).href },
        displayName: hub.label(device),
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
      <Show when={hub.devices().find((device) => device.id === hub.naming()?.id)}>
        {(device) => (
          <NameSheet
            title={language.t("phoneNames.title")}
            field={language.t("phoneNames.field")}
            hint={language.t("phoneNames.hint")}
            initial={hub.label(device())}
            skipLabel={hub.naming()?.rename ? language.t("common.cancel") : language.t("phoneNames.skip")}
            onConfirm={(value) => {
              const current = device()
              hub.nameDevice(current, value)
              hub.setNaming(undefined)
            }}
            onSkip={() => {
              // Rename's 取消 leaves the name as it was; a new pairing's 跳过 keeps the computer's own name.
              const current = device()

              if (!hub.naming()?.rename) hub.nameDevice(current, "")

              hub.setNaming(undefined)
            }}
          />
        )}
      </Show>
      <Show when={hub.mode().type === "naming"}>
        <NameSheet
          title={language.t("phoneNames.phone")}
          field={language.t("phoneNames.phoneField")}
          hint={language.t("phoneNames.phoneHint")}
          initial={hub.defaultName()}
          skipLabel={language.t("phoneNames.skip")}
          onConfirm={hub.namePhone}
          onSkip={() => hub.namePhone("")}
          onCancel={hub.cancelPhoneName}
        />
      </Show>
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

// A name the user picks in a bottom sheet, with the name selected when it opens. Skipping and tapping outside
// both send `onSkip`, which keeps the default; `onCancel` is shown only where the sheet can abandon the action.
function NameSheet(props: {
  title: string
  field: string
  hint: string
  initial: string
  skipLabel: string
  onConfirm: (value: string) => void
  onSkip: () => void
  onCancel?: () => void
}) {
  const language = useLanguage()
  const [value, setValue] = createSignal(props.initial)
  let input!: HTMLInputElement

  onMount(() => {
    input.focus()
    input.select()
  })

  return (
    <div class="phone-hub-overlay">
      <button class="phone-hub-scrim" type="button" aria-label={props.skipLabel} onClick={props.onSkip} />
      <form
        class="phone-hub-sheet"
        role="dialog"
        aria-label={props.title}
        onSubmit={(event) => {
          event.preventDefault()
          props.onConfirm(value())
        }}
      >
        <div class="phone-hub-grab" />
        <p class="phone-name-title">{props.title}</p>
        <input
          ref={input}
          class="phone-name-input"
          type="text"
          autocomplete="off"
          aria-label={props.field}
          value={value()}
          onInput={(event) => setValue(event.currentTarget.value)}
        />
        <p class="phone-hub-hint">{props.hint}</p>
        <div class="phone-name-actions">
          <Show when={props.onCancel}>
            {(cancel) => (
              <Button type="button" variant="neutral" onClick={cancel()}>
                {language.t("common.cancel")}
              </Button>
            )}
          </Show>
          <Button type="button" variant="neutral" onClick={props.onSkip}>
            {props.skipLabel}
          </Button>
          <Button type="submit" variant="contrast">
            {language.t("phoneNames.confirm")}
          </Button>
        </div>
      </form>
    </div>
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
                <Button variant="contrast" onClick={() => void hub?.retry(code())}>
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
                <b>{hub.label(device)}</b>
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
            <div class="phone-hub-sheet" role="dialog" aria-label={hub.label(device())}>
              <div class="phone-hub-grab" />
              <div class="phone-hub-detail">
                <Icon name="phone-monitor" class="size-[26px]" />
                <span>
                  <b>{hub.label(device())}</b>
                  <small>{language.t(device().online ? "phoneHub.online" : "phoneHub.offline")}</small>
                </span>
              </div>
              <button
                class="phone-hub-rename"
                onClick={() => {
                  const id = device().id
                  setSelected(undefined)
                  hub.setNaming({ id, rename: true })
                }}
              >
                <Icon name="phone-pencil" class="size-[22px]" />
                {language.t("common.rename")}
              </button>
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
