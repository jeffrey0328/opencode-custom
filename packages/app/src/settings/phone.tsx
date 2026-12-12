import { createMediaQuery } from "@solid-primitives/media"
import { For, Show } from "solid-js"
import { Icon } from "@opencode/ui/icon"
import { useLanguage } from "@/runtime/i18n/language"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { useServerPendingCount } from "@/session/requests/pending"
import { PendingBadge } from "@/shell/titlebar/mobile-header"
import { createAppearanceSettingsController } from "@/settings/general/controllers"
import "@/shell/mobile-theme.css"

const sectionHead = "flex min-h-6 items-center justify-between px-1.5 text-[0.87em] [font-weight:600] text-[color:var(--phone-muted)]"

const card = "overflow-hidden rounded-[14px] border border-[color:var(--phone-line)] bg-[color:var(--phone-primary)]"

const row = "flex min-h-[56px] w-full items-center gap-3 px-3.5 py-1.5 text-start"

const rowIcon = "relative flex shrink-0 text-[color:var(--phone-muted)]"

const segment = "flex rounded-full bg-[color:var(--phone-surface-2)] p-0.5"

const segmentButton = `
  flex size-10 items-center justify-center rounded-full text-[color:var(--phone-muted)]
  aria-pressed:bg-[color:var(--phone-primary)] aria-pressed:text-[color:var(--phone-fg)]
  aria-pressed:shadow-[0_1px_3px_rgba(0,0,0,0.18)]
`

/**
 * The phone's Settings page, as the approved prototype draws it: cards with small headings. Each card's rows come from
 * the task that owns it; a card whose feature is not built yet says so.
 */
export function PhoneSettings() {
  const language = useLanguage()
  const servers = useServers()
  const global = useGlobal()
  const appearance = createAppearanceSettingsController()
  const prefersDark = createMediaQuery("(prefers-color-scheme: dark)")

  const scheme = () => {
    const current = appearance.scheme.current()

    if (current === "system") return prefersDark() ? "dark" : "light"

    return current
  }

  return (
    <div
      data-scrollable
      data-slot="phone-settings"
      class="flex min-h-0 w-full flex-1 flex-col gap-4 overflow-y-auto px-8 pb-6 pt-6 text-[15px] leading-[1.5] text-[color:var(--phone-fg)]"
    >
      <div class={sectionHead}>{language.t("settings.phone.devices")}</div>
      <div class={card}>
        <Show
          when={servers.visible.length > 0}
          fallback={<p class="px-3.5 py-4 text-[color:var(--phone-muted)]">{language.t("settings.phone.devices.empty")}</p>}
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
              onClick={() => appearance.scheme.select("light")}
            >
              <Icon name="phone-sun" class="size-5" />
            </button>
            <button
              type="button"
              data-action="phone-scheme-dark"
              class={segmentButton}
              aria-pressed={scheme() === "dark"}
              aria-label={language.t("theme.scheme.dark")}
              onClick={() => appearance.scheme.select("dark")}
            >
              <Icon name="phone-moon" class="size-5" />
            </button>
          </div>
        </div>
      </div>

      <div class={sectionHead}>{language.t("settings.phone.voice")}</div>
      <div class={card}>
        <p class="px-3.5 py-4 text-[color:var(--phone-muted)]">{language.t("settings.phone.voice.unavailable")}</p>
      </div>
    </div>
  )
}
