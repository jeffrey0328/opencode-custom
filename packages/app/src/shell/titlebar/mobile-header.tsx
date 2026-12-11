import { For, Match, Show, Switch } from "solid-js"
import { ActivityRing } from "@opencode/ui/activity-ring"
import { Icon } from "@opencode/ui/icon"
import { IconButton } from "@opencode/ui/icon-button"
import { Menu } from "@opencode/ui/menu"
import { useLanguage } from "@/runtime/i18n/language"
import type { MobileHeaderKind } from "./mobile-header-kind"

export type MobileHeaderDevice = {
  key: string
  label: string
  /** Requests on this device waiting for you. */
  pending: number
  selected: boolean
}

/** The phone titlebar's content. The caller picks the data; this only lays it out. */
export function MobileHeader(props: {
  kind: MobileHeaderKind
  title: string
  /** The line under a conversation's title. */
  subtitle?: string
  working?: boolean
  devices: MobileHeaderDevice[]
  onSelectDevice: (key: string) => void
  onBack: () => void
  /** Absent where the page is Settings itself. */
  onSettings?: () => void
}) {
  const language = useLanguage()

  const current = () => props.devices.find((device) => device.selected) ?? props.devices[0]
  const pendingTotal = () => props.devices.reduce((total, device) => total + device.pending, 0)

  const settingsButton = () => (
    <Show when={props.onSettings}>
      {(open) => (
        <IconButton
          type="button"
          variant="ghost-muted"
          size="large"
          class="!w-9 shrink-0"
          data-action="mobile-settings"
          icon={<Icon name="settings-gear" />}
          aria-label={language.t("sidebar.settings")}
          onClick={open()}
        />
      )}
    </Show>
  )

  return (
    <div data-slot="mobile-header" data-kind={props.kind} class="flex min-w-0 flex-1 items-center gap-1">
      <Switch>
        <Match when={props.kind === "list"}>
          <Menu placement="bottom-start" gutter={8}>
            <Menu.Trigger
              data-slot="mobile-device-trigger"
              aria-label={language.t("titlebar.mobile.devices")}
              class="flex h-7 min-w-0 items-center gap-2 rounded-[6px] px-2 text-[13px] leading-[var(--line-height-compact)] text-v2-text-text-base focus-visible:-outline-offset-2 [app-region:no-drag]"
            >
              <Icon name="monitor" class="shrink-0" />
              <span class="min-w-0 truncate">{current()?.label}</span>
              <Show when={pendingTotal() > 0}>
                <PendingBadge count={pendingTotal()} />
              </Show>
              <Icon name="chevron-down" class="shrink-0" />
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Content data-slot="mobile-device-menu" onEscapeKeyDown={(event) => event.stopPropagation()}>
                <Menu.RadioGroup value={current()?.key} onChange={props.onSelectDevice}>
                  <For each={props.devices}>
                    {(device) => (
                      <Menu.RadioItem value={device.key} closeOnSelect>
                        <Icon name="monitor" />
                        <span class="min-w-0 flex-1 truncate">{device.label}</span>
                        <Show when={device.pending > 0}>
                          <PendingBadge count={device.pending} />
                        </Show>
                      </Menu.RadioItem>
                    )}
                  </For>
                </Menu.RadioGroup>
              </Menu.Content>
            </Menu.Portal>
          </Menu>
          <IconButton
            type="button"
            variant="ghost-muted"
            size="large"
            class="!w-9 shrink-0"
            data-action="mobile-cloud"
            disabled
            icon={<Icon name="cloud" />}
            aria-label={language.t("titlebar.mobile.cloud")}
          />
          <div class="min-w-0 flex-1" />
          {settingsButton()}
        </Match>
        <Match when={props.kind === "settings"}>
          <div class="min-w-0 flex-1" />
        </Match>
        <Match when={true}>
          <IconButton
            type="button"
            variant="ghost-muted"
            size="large"
            class="!w-9 shrink-0"
            data-action="mobile-back"
            icon={<Icon name="arrow-left" />}
            aria-label={language.t("titlebar.mobile.back")}
            onClick={props.onBack}
          />
          <div class="flex min-w-0 flex-1 flex-col justify-center text-start">
            <span
              data-slot="mobile-tab-title"
              dir="auto"
              class="truncate text-[13px] leading-[var(--line-height-compact)] text-v2-text-text-base"
            >
              {props.title}
            </span>
            <Show when={props.subtitle}>
              <span
                data-slot="mobile-tab-subtitle"
                dir="auto"
                class="truncate text-[11px] leading-[var(--line-height-tight)] text-v2-text-text-muted"
              >
                {props.subtitle}
              </span>
            </Show>
          </div>
          <Show when={props.working}>
            <ActivityRing />
          </Show>
          {settingsButton()}
        </Match>
      </Switch>
    </div>
  )
}

function PendingBadge(props: { count: number }) {
  const language = useLanguage()

  return (
    <span
      data-slot="mobile-pending-badge"
      role="img"
      aria-label={language.plural("titlebar.mobile.pending", props.count)}
      class="inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-v2-state-fg-warning px-1 text-[11px] font-medium leading-[var(--line-height-tight)] text-v2-background-bg-deep"
    >
      {props.count}
    </span>
  )
}
