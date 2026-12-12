import { createMediaQuery } from "@solid-primitives/media"
import { createEffect, createSignal, For, onCleanup, Show } from "solid-js"
import { Icon } from "@opencode/ui/icon"
import { useLanguage } from "@/runtime/i18n/language"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { useServerPendingCount } from "@/session/requests/pending"
import { PendingBadge } from "@/shell/titlebar/mobile-header"
import { HubDevices } from "@/phone-hub"
import { phoneHub } from "@/runtime/platform/phone-hub"
import { appName } from "@/runtime/platform/brand"
import { VoiceSettings } from "@/phone-voice"
import { createAppearanceSettingsController } from "@/settings/general/controllers"
import { phoneAppearanceCopy } from "@/settings/appearance/phone-copy"
import { PhonePalette } from "@/settings/appearance/phone-palette"
import { active, closed, preview, transition } from "@/settings/appearance/phone-palette-machine"
import "@/shell/mobile-theme.css"
import "./phone-settings.css"

const sectionHead =
  "mb-[-10px] flex min-h-6 items-center justify-between px-1.5 text-[0.87em] [font-weight:600] text-[color:var(--phone-muted)]"

const card =
  "phone-settings-card shrink-0 overflow-hidden rounded-[14px] border border-[color:var(--phone-line)] bg-[color:var(--phone-primary)]"

const row = "flex min-h-[56px] w-full items-center gap-3 px-3.5 py-1.5 text-start"

const rowIcon = "relative flex shrink-0 text-[color:var(--phone-muted)]"

const segment = "flex rounded-full bg-[color:var(--phone-surface-2)] p-0.5"

const segmentButton = `
  flex size-10 items-center justify-center rounded-full text-[color:var(--phone-muted)]
  aria-pressed:bg-[color:var(--phone-primary)] aria-pressed:text-[color:var(--phone-fg)]
  aria-pressed:shadow-[0_1px_3px_rgba(0,0,0,0.18)]
`

const colorOptions = [
  {
    key: "primary" as const,
    label: phoneAppearanceCopy.color.primary,
    icon: "phone-layers" as const,
    token: "--phone-primary",
    previewColor: "var(--phone-fg)",
  },
  {
    key: "background" as const,
    label: phoneAppearanceCopy.color.background,
    icon: "phone-droplet" as const,
    token: "--phone-bg",
    previewColor: "var(--phone-fg)",
  },
  {
    key: "accent" as const,
    label: phoneAppearanceCopy.color.accent,
    icon: "phone-spark" as const,
    token: "--phone-accent",
    previewColor: "var(--phone-on-accent)",
  },
  {
    key: "warning" as const,
    label: phoneAppearanceCopy.color.warning,
    icon: "phone-bell" as const,
    token: "--phone-warn",
    previewColor: "var(--phone-on-warn)",
  },
]

const fontSizeOptions = [
  { value: 14, label: phoneAppearanceCopy.fontSize.small },
  { value: 15, label: phoneAppearanceCopy.fontSize.medium },
  { value: 17, label: phoneAppearanceCopy.fontSize.large },
]

/**
 * The phone's Settings page, as the approved prototype draws it: cards with small headings. Each card's rows come from
 * the task that owns it; a card whose feature is not built yet says so.
 */
export function PhoneSettings(props: { onAddDevice: () => void }) {
  const language = useLanguage()
  const servers = useServers()
  const global = useGlobal()
  const appearance = createAppearanceSettingsController()
  const prefersDark = createMediaQuery("(prefers-color-scheme: dark)")
  const [picker, setPicker] = createSignal(closed)
  const dispatch = (event: Parameters<typeof transition>[1]) => setPicker((state) => transition(state, event))

  // Preview on the whole phone, but only write settings when the gesture finishes.
  createEffect(() => {
    const color = preview(picker())
    const option = colorOptions.find((item) => item.key === active(picker()))

    if (!color || !option) return
    const style = document.documentElement.style
    style.setProperty(option.token, color)
    onCleanup(() => style.removeProperty(option.token))
  })

  const scheme = () => {
    const current = appearance.scheme.current()

    if (current === "system") return prefersDark() ? "dark" : "light"

    return current
  }

  return (
    <div
      data-scrollable
      data-slot="phone-settings"
      class="phone-settings flex min-h-0 w-full flex-1 flex-col gap-4 overflow-y-auto px-4 pb-6 pt-2 text-[length:var(--phone-font-size)] leading-[1.5] text-[color:var(--phone-fg)]"
    >
      <Show when={!phoneHub} fallback={<HubDevices onAdd={props.onAddDevice} />}>
        <div class={sectionHead}>{language.t("settings.phone.devices")}</div>
        <div class={card}>
          <Show
            when={servers.visible.length > 0}
            fallback={
              <p class="px-3.5 py-4 text-[color:var(--phone-muted)]">{language.t("settings.phone.devices.empty")}</p>
            }
          >
            <For each={servers.visible}>
              {(conn) => {
                const key = ServerConnection.key(conn)
                const online = () => global.servers.health[key]?.type === "healthy"
                const pending = useServerPendingCount(() => key)

                const detail = () =>
                  !online()
                    ? language.t("titlebar.mobile.device.offline")
                    : conn.type === "http"
                      ? (URL.parse(conn.http.url)?.host ?? conn.http.url)
                      : conn.type === "sidecar"
                        ? language.t("titlebar.mobile.device.local")
                        : ""

                return (
                  <div class={row}>
                    <span class={rowIcon}>
                      <Icon name="phone-monitor" class="size-[22px]" classList={{ "opacity-50": !online() }} />
                      <i
                        class="absolute -bottom-[3px] -right-1 block size-2.5 rounded-full border-2 border-[color:var(--phone-primary)]"
                        classList={{
                          "bg-[color:var(--phone-accent)]": online(),
                          "bg-[color:var(--phone-muted)]": !online(),
                        }}
                      />
                    </span>
                    <span class="min-w-0 flex-1">
                      <b class="block truncate [font-weight:600]">{servers.label(conn)}</b>
                      <small class="block truncate text-[0.8em] leading-[1.3] text-[color:var(--phone-muted)]">
                        {detail()}
                      </small>
                    </span>
                    <Show when={pending() > 0}>
                      <PendingBadge count={pending()} />
                    </Show>
                  </div>
                )
              }}
            </For>
          </Show>
        </div>
      </Show>

      <div class={sectionHead}>{language.t("settings.phone.appearance")}</div>
      <div class={card}>
        <div class={row}>
          <span class={rowIcon}>
            <Icon name={scheme() === "dark" ? "phone-moon" : "phone-sun"} class="size-[22px]" />
          </span>
          <span class="min-w-0 flex-1">{language.t("settings.phone.scheme")}</span>
          <div class={segment} role="group" aria-label={language.t("settings.phone.scheme")}>
            <button
              type="button"
              data-action="phone-scheme-light"
              class={segmentButton}
              aria-pressed={scheme() === "light"}
              aria-label={language.t("theme.scheme.light")}
              onClick={() => {
                dispatch({ type: "close" })
                appearance.scheme.select("light")
              }}
            >
              <Icon name="phone-sun" class="size-5" />
            </button>
            <button
              type="button"
              data-action="phone-scheme-dark"
              class={segmentButton}
              aria-pressed={scheme() === "dark"}
              aria-label={language.t("theme.scheme.dark")}
              onClick={() => {
                dispatch({ type: "close" })
                appearance.scheme.select("dark")
              }}
            >
              <Icon name="phone-moon" class="size-5" />
            </button>
          </div>
        </div>
        <For each={colorOptions}>
          {(option) => {
            const current = () => appearance.phoneColors.current()[option.key]
            const expanded = () => active(picker()) === option.key
            let button: HTMLButtonElement | undefined

            return (
              <div
                onKeyDown={(event) => {
                  if (event.key !== "Escape" || !expanded()) return
                  event.preventDefault()
                  dispatch({ type: "close" })
                  button?.focus({ preventScroll: true })
                }}
              >
                <button
                  ref={button}
                  type="button"
                  class={row}
                  data-action={`phone-color-${option.key}`}
                  aria-expanded={expanded()}
                  onClick={() => dispatch({ type: "toggle", key: option.key })}
                >
                  <span class={rowIcon}>
                    <Icon name={option.icon} class="size-[22px]" />
                  </span>
                  <span class="min-w-0 flex-1">
                    {option.label}
                    <small class="block text-[0.8em] leading-[1.3] text-[color:var(--phone-muted)]">
                      {((expanded() && preview(picker())) || current()).toUpperCase()}
                    </small>
                  </span>
                  <span class="phone-color-picker">
                    <span style={{ background: `var(${option.token})` }} />
                  </span>
                </button>
                <Show when={expanded() && scheme()} keyed>
                  {(mode) => (
                    <PhonePalette
                      color={current()}
                      surface={option.key === "primary" || option.key === "background"}
                      scheme={mode}
                      onPreview={(color) => dispatch({ type: "preview", color })}
                      onCancel={() => dispatch({ type: "finish" })}
                      onSelect={(value) => {
                        appearance.phoneColors.select(option.key, value)
                        dispatch({ type: "finish" })
                      }}
                    />
                  )}
                </Show>
              </div>
            )
          }}
        </For>
        <div class="flex flex-wrap gap-2 px-3.5 py-3" aria-label={phoneAppearanceCopy.color.preview}>
          <For each={colorOptions}>
            {(option) => (
              <span
                class="rounded-full border border-[color:var(--phone-line)] px-3 py-1 text-xs"
                style={{ background: `var(${option.token})`, color: option.previewColor }}
              >
                {option.label}
              </span>
            )}
          </For>
        </div>
        <button
          type="button"
          data-action="phone-colors-reset"
          class={`${row} text-[color:var(--phone-accent)]`}
          onClick={() => {
            dispatch({ type: "close" })
            appearance.phoneColors.reset()
          }}
        >
          <span class={rowIcon}>
            <Icon name="phone-rotate" class="size-[22px]" />
          </span>
          <span class="flex-1 text-start">{phoneAppearanceCopy.color.reset}</span>
        </button>
        <div class={row}>
          <span class={rowIcon}>
            <Icon name="phone-sliders" class="size-[22px]" />
          </span>
          <span class="min-w-0 flex-1">{phoneAppearanceCopy.fontSize.title}</span>
          <div class={segment} role="group" aria-label={phoneAppearanceCopy.fontSize.title}>
            <For each={fontSizeOptions}>
              {(option) => (
                <button
                  type="button"
                  data-action={`phone-font-size-${option.value}`}
                  class={segmentButton}
                  aria-pressed={appearance.fontSize.current() === option.value}
                  aria-label={`${option.label}字号`}
                  onClick={() => appearance.fontSize.select(option.value)}
                >
                  <span style={{ "font-size": `${option.value}px` }}>A</span>
                </button>
              )}
            </For>
          </div>
        </div>
      </div>

      <div class={sectionHead}>{language.t("settings.phone.voice")}</div>
      <div class={card}>
        <VoiceSettings />
      </div>
      <Show when={phoneHub}>
        <div class="text-center text-13-medium text-[color:var(--phone-muted)]">{appName}</div>
      </Show>
    </div>
  )
}
