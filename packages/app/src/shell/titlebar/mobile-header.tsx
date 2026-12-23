import { createEffect, createSignal, For, Match, onCleanup, Show, Switch } from "solid-js"
import { Icon } from "@opencode/ui/icon"
import { useLanguage } from "@/runtime/i18n/language"
import "@/shell/mobile-theme.css"
import type { MobileHeaderKind } from "./mobile-header-kind"

export type MobileHeaderDevice = {
  key: string
  label: string
  /** Requests on this device waiting for you. */
  pending: number
  selected: boolean
  online: boolean
  /** The second line of the device's row in the menu: where it is reached. */
  detail: string
}

export type MobileHeaderState = "idle" | "working" | "waiting"

const iconButton = `
  flex size-11 shrink-0 items-center justify-center rounded-full text-[color:var(--phone-muted)]
  hover:bg-[color:var(--phone-surface-2)] [app-region:no-drag]
`

const spinner = `
  block size-3.5 shrink-0 animate-spin rounded-full border-2 border-[color:var(--phone-line)]
  border-t-[color:var(--phone-accent)] motion-reduce:animate-none
`

/** The phone titlebar's content. The caller picks the data; this only lays it out. */
export function MobileHeader(props: {
  kind: MobileHeaderKind
  title: string
  /** The line under a conversation's title. */
  subtitle?: string
  state: MobileHeaderState
  devices: MobileHeaderDevice[]
  onSelectDevice: (key: string) => void
  onBack: () => void
  backLabel?: string
  /** Absent where the page is Settings itself. */
  onSettings?: () => void
  /** Opens the conversation's web pages; shown on conversation pages in place of Settings. */
  onWeb?: () => void
}) {
  const language = useLanguage()
  const [menuOpen, setMenuOpen] = createSignal(false)
  let trigger: HTMLButtonElement | undefined
  let menu: HTMLDivElement | undefined

  const current = () => props.devices.find((device) => device.selected) ?? props.devices[0]
  const pending = () => props.devices.reduce((count, device) => count + device.pending, 0)

  const backLabel = () =>
    props.kind === "settings" ? language.t("settings.backToApp") : language.t("titlebar.mobile.back")

  const closeMenu = (restoreFocus: boolean) => {
    setMenuOpen(false)

    if (restoreFocus) queueMicrotask(() => trigger?.focus({ preventScroll: true }))
  }

  // An open menu takes the keyboard: its checked device has focus, and Escape closes it from anywhere.
  createEffect(() => {
    if (!menuOpen()) return

    queueMicrotask(() =>
      menu
        ?.querySelector<HTMLButtonElement>('[role="menuitemradio"][aria-checked="true"]')
        ?.focus({ preventScroll: true }),
    )

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return

      event.preventDefault()
      event.stopPropagation()
      closeMenu(true)
    }

    document.addEventListener("keydown", onKeyDown, true)
    onCleanup(() => document.removeEventListener("keydown", onKeyDown, true))
  })

  const settingsButton = () => (
    <Show when={props.onSettings}>
      {(open) => (
        <button
          type="button"
          data-action="mobile-settings"
          class={iconButton}
          aria-label={language.t("sidebar.settings")}
          onClick={open()}
        >
          <Icon name="phone-sliders" class="size-6" />
        </button>
      )}
    </Show>
  )

  return (
    <div
      data-slot="mobile-header"
      data-kind={props.kind}
      class="flex size-full min-w-0 items-center gap-1 pb-1 pe-2 pt-2 text-[length:var(--phone-font-size)] leading-[1.5] text-[color:var(--phone-fg)]"
      classList={{
        "ps-3": props.kind === "list",
        "ps-1": props.kind === "conversation" || props.kind === "page",
        // Settings sits 8px lower and 16px in, as the approved prototype draws its header.
        "ps-5 pt-4": props.kind === "settings",
      }}
    >
      <Switch>
        <Match when={props.kind === "list"}>
          <div class="flex min-w-0 flex-1 items-center gap-1.5 py-0.5">
            <button
              type="button"
              ref={trigger}
              data-slot="mobile-device-trigger"
              aria-haspopup="menu"
              aria-expanded={menuOpen()}
              aria-label={language.t("titlebar.mobile.devices")}
              class="flex h-11 min-w-11 shrink-0 items-center gap-2 rounded-full bg-[color:var(--phone-primary)] ps-[11px] pe-3 shadow-[0_1px_4px_rgba(0,0,0,0.14)] [app-region:no-drag]"
              classList={{ "text-[color:var(--phone-muted)]": !current()?.online }}
              onClick={() => setMenuOpen(!menuOpen())}
            >
              <span class="relative flex">
                <Icon name="phone-monitor" class="size-6" classList={{ "opacity-50": !current()?.online }} />
                <DeviceDot online={!!current()?.online} />
              </span>
              <span class="max-w-[9em] truncate [font-weight:600]">{current()?.label}</span>
              <Show when={pending() > 0}>
                <PendingBadge count={pending()} />
              </Show>
              <Icon name="phone-chevron-down" class="size-4 shrink-0" />
            </button>
            <Show when={menuOpen()}>
              <div
                class="fixed inset-x-0 bottom-0 top-[calc(60px+env(safe-area-inset-top,0px))] z-40 bg-black/18 [app-region:no-drag]"
                onClick={() => closeMenu(false)}
              />
              <div
                ref={menu}
                role="menu"
                aria-label={language.t("titlebar.mobile.devices")}
                data-slot="mobile-device-menu"
                class="absolute left-3 top-[calc(100%+2px)] z-50 max-h-[calc(100dvh-77px)] w-[min(360px,calc(100%-24px))] overflow-y-auto rounded-[18px] border border-[color:var(--phone-line)] bg-[color:var(--phone-primary)] p-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.25)] [app-region:no-drag]"
                onKeyDown={(event) => {
                  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return

                  const items = [...(menu?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? [])]
                  const index = items.findIndex((item) => item === document.activeElement)
                  const next = event.key === "ArrowDown" ? index + 1 : index - 1

                  if (items.length === 0) return

                  event.preventDefault()
                  items[(next + items.length) % items.length]?.focus({ preventScroll: true })
                }}
              >
                <For each={props.devices}>
                  {(device) => (
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={device.selected}
                      class="flex min-h-[52px] w-full items-center gap-3 rounded-[12px] px-2.5 py-1.5 text-start hover:bg-[color:var(--phone-surface-2)]"
                      classList={{ "bg-[color:var(--phone-surface-2)]": device.selected }}
                      onClick={() => {
                        props.onSelectDevice(device.key)
                        closeMenu(true)
                      }}
                    >
                      <span class="relative flex text-[color:var(--phone-muted)]">
                        <Icon name="phone-monitor" class="size-[22px]" classList={{ "opacity-50": !device.online }} />
                        <DeviceDot online={device.online} />
                      </span>
                      <span class="min-w-0 flex-1">
                        <b class="block truncate [font-weight:600]">{device.label}</b>
                        <small class="block truncate text-[0.8em] leading-[1.3] text-[color:var(--phone-muted)]">
                          {device.detail}
                        </small>
                      </span>
                      <Show when={device.pending > 0}>
                        <PendingBadge count={device.pending} />
                      </Show>
                    </button>
                  )}
                </For>
              </div>
            </Show>
            <button
              type="button"
              data-action="mobile-cloud"
              disabled
              class="flex h-11 min-w-11 shrink-0 items-center justify-center rounded-full px-[11px] text-[color:var(--phone-muted)] disabled:cursor-not-allowed disabled:opacity-40"
              aria-label={language.t("titlebar.mobile.cloud")}
              title={language.t("titlebar.mobile.cloud")}
            >
              <Icon name="phone-cloud" class="size-6" />
            </button>
          </div>
          {settingsButton()}
        </Match>
        <Match when={props.kind === "settings"}>
          <button
            type="button"
            data-action="mobile-back"
            class={iconButton}
            aria-label={props.backLabel ?? backLabel()}
            onClick={props.onBack}
          >
            <Icon name="phone-arrow-left" class="size-6 rtl:-scale-x-100" />
          </button>
          <div class="flex min-h-12 min-w-0 flex-1 items-center px-1">
            <span dir="auto" class="truncate [font-weight:600]">
              {props.title}
            </span>
          </div>
        </Match>
        <Match when={true}>
          <button
            type="button"
            data-action="mobile-back"
            class={iconButton}
            aria-label={props.backLabel ?? backLabel()}
            onClick={props.onBack}
          >
            <Icon name="phone-arrow-left" class="size-6 rtl:-scale-x-100" />
          </button>
          <div class="flex min-h-12 min-w-0 flex-1 items-center gap-2 px-1">
            <span class="flex min-w-0 flex-1 flex-col leading-[1.3]">
              <span data-slot="mobile-tab-title" dir="auto" class="block truncate [font-weight:600]">
                {props.title}
              </span>
              <Show when={props.subtitle}>
                <span
                  data-slot="mobile-tab-subtitle"
                  dir="auto"
                  class="block break-words text-[12px] text-[color:var(--phone-muted)]"
                >
                  {props.subtitle}
                </span>
              </Show>
            </span>
            <Show when={props.state === "working"}>
              <i data-slot="mobile-working" class={spinner} />
            </Show>
            <Show when={props.state === "waiting"}>
              <i data-slot="mobile-waiting" class="block size-2 shrink-0 rounded-full bg-[color:var(--phone-warn)]" />
            </Show>
          </div>
          <Show when={props.onWeb}>
            {(open) => (
              <button
                type="button"
                data-action="mobile-web"
                class={iconButton}
                aria-label={language.t("titlebar.mobile.web.button")}
                onClick={open()}
              >
                <Icon name="phone-link" class="size-6" />
              </button>
            )}
          </Show>
        </Match>
      </Switch>
    </div>
  )
}

function DeviceDot(props: { online: boolean }) {
  return (
    <i
      data-slot="mobile-device-dot"
      class="absolute -bottom-[3px] -right-1 block size-2.5 rounded-full border-2 border-[color:var(--phone-primary)]"
      classList={{
        "bg-[color:var(--phone-accent)]": props.online,
        "bg-[color:var(--phone-muted)]": !props.online,
      }}
    />
  )
}

export function PendingBadge(props: { count: number }) {
  const language = useLanguage()

  return (
    <span
      data-slot="mobile-pending-badge"
      role="img"
      aria-label={language.plural("titlebar.mobile.pending", props.count)}
      class="h-[18px] min-w-[18px] shrink-0 rounded-[9px] bg-[color:var(--phone-warn)] px-[5px] text-center text-[11px] [font-weight:700] leading-[18px] text-[color:var(--phone-on-warn)]"
    >
      {props.count}
    </span>
  )
}
