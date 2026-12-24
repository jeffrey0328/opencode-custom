import { For, Show } from "solid-js"
import { Icon } from "@opencode/ui/icon"
import { Menu } from "@opencode/ui/menu"
import { MenuScroll } from "@opencode/ui/menu-scroll"
import { useLanguage } from "@/runtime/i18n/language"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useConversations } from "@/shell/conversations"

type ConversationsModel = NonNullable<ReturnType<typeof useConversations>>

export function ConversationDeviceMenu(props: {
  model: ConversationsModel
  class?: string
  onBeforeSelect?: () => void
}) {
  const language = useLanguage()
  const servers = useServers()

  const deviceName = (conn: ServerConnection.Any) =>
    servers.current(conn) ? language.t("titlebar.mobile.device.local") : servers.label(conn)

  return (
    <Menu placement="bottom-start" gutter={7}>
      <Menu.Trigger class={props.class ?? "conversation-device"} aria-label={language.t("titlebar.mobile.devices")}>
        <span class="relative">
          <Icon name="phone-monitor" class="size-5" />
          <span
            class="absolute -end-0.5 bottom-0 size-2 rounded-full"
            classList={{
              "bg-v2-state-fg-success": props.model.ctx()?.sdk.connection.status() === "connected",
              "bg-v2-state-fg-warning": props.model.ctx()?.sdk.connection.status() !== "connected",
            }}
          />
        </span>
        <Show when={props.model.connection()}>{(conn) => <bdi class="truncate">{deviceName(conn())}</bdi>}</Show>
        <Show when={props.model.waitingElsewhere()}>
          {(count) => <WaitingPill count={count()} />}
        </Show>
        <Icon name="chevron-down" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content class="bean-flyout bean-flyout-devices">
          <Menu.Group>
            <Menu.GroupLabel>{language.t("titlebar.mobile.devices")}</Menu.GroupLabel>
            <MenuScroll viewportClass="p-[7px] pt-0">
              <For each={servers.visible}>
                {(conn) => (
                  <Menu.Item
                    data-current={ServerConnection.key(conn) === props.model.server() || undefined}
                    onSelect={() => {
                      if (ServerConnection.key(conn) === props.model.server()) return
                      props.onBeforeSelect?.()
                      props.model.openHome(ServerConnection.key(conn))
                    }}
                  >
                    <Icon name="phone-monitor" />
                    <span class="min-w-0 flex-1">
                      <bdi class="block truncate font-medium">{deviceName(conn)}</bdi>
                      <Show when={servers.current(conn)}>
                        <span class="block text-xs text-v2-text-text-muted">
                          {language.t("titlebar.mobile.device.current")}
                        </span>
                      </Show>
                    </span>
                    <Show when={ServerConnection.key(conn) !== props.model.server() && props.model.waitingOn(ServerConnection.key(conn))}>
                      {(count) => <WaitingPill count={count()} />}
                    </Show>
                    <Show when={ServerConnection.key(conn) === props.model.server()}>
                      <Icon name="phone-check" />
                    </Show>
                  </Menu.Item>
                )}
              </For>
            </MenuScroll>
          </Menu.Group>
        </Menu.Content>
      </Menu.Portal>
    </Menu>
  )
}

function WaitingPill(props: { count: number }) {
  const language = useLanguage()

  return (
    <span
      data-slot="device-waiting"
      role="img"
      aria-label={language.plural("titlebar.mobile.device.waiting", props.count)}
      class="inline-block min-w-3.5 shrink-0 rounded-full bg-v2-state-fg-warning px-0.5 text-center text-[10px] leading-3.5 text-v2-background-bg-base"
    >
      {props.count}
    </span>
  )
}

/** The device breadcrumb shown at the start of the titlebar while the conversation sidebar is collapsed. */
export function CollapsedDeviceBreadcrumb() {
  const model = useConversations()

  return (
    <Show when={model && !model.sidebarOpen() ? model : undefined}>
      {(current) => (
        <>
          <ConversationDeviceMenu model={current()} class="conversation-device-crumb" />
          <span class="conversation-crumb-slash" aria-hidden="true">
            /
          </span>
        </>
      )}
    </Show>
  )
}
