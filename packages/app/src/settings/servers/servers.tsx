import { Button } from "@opencode/ui/button"
import { Icon } from "@opencode/ui/icon"
import { Dialog, DialogFooter, DialogHeader, DialogTitleGroup } from "@opencode/ui/dialog"
import { useDialog } from "@opencode/ui/context/dialog"
import { createMemo, For, Show, type Component } from "solid-js"
import { ServerRowMenu } from "@/servers/registry/row-menu"
import { ServerHealthIndicator } from "@/servers/registry/row"
import { PluginServerRow } from "@/servers/registry/plugin-row"
import { AddServerMenu } from "@/servers/registry/add-menu"
import { useLanguage } from "@/runtime/i18n/language"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useServerCollectionController } from "@/servers/registry/controller"
import { DialogServer } from "@/servers/connect/dialog"
import { SettingsList } from "@/settings/list"
import { ShellSetting } from "@/settings/general/general"
import { createServerShellController } from "@/settings/general/controllers"
import type { SettingsServer } from "./inventory"
import { serverPagesConnection, unauthorizedHttpServer } from "./machine"
import "@/settings/settings.css"

/** The only server's connection and preferences. */
export const SettingsServerGeneral: Component<{ entry: SettingsServer; onAddServer: () => void }> = (props) => {
  const language = useLanguage()

  return (
    <>
      <SettingsServersHeader title={language.t("settings.section.server")} onAddServer={props.onAddServer} />

      <div class="settings-tab-body settings-tab-body--sectioned">
        <section class="settings-section settings-server-connection" data-component="settings-server-connection">
          <h3 class="settings-section-title">{language.t("settings.server.section.connection")}</h3>
          <SettingsList>
            <ServerConnectionRow entry={props.entry} />
          </SettingsList>
        </section>

        <Show when={serverPagesConnection(props.entry.availability)} keyed>
          {(server) => (
            <section class="settings-section">
              <h3 class="settings-section-title">{language.t("settings.tab.preferences")}</h3>
              <SettingsList>
                <ServerShell server={server} />
              </SettingsList>
            </section>
          )}
        </Show>
      </div>
    </>
  )
}

/** Every server, each with its connection and terminal shell. */
export const SettingsServerList: Component<{
  title?: string
  servers: readonly SettingsServer[]
  /** The server whose shell row search results reveal. */
  selected?: string
  onAddServer: () => void
  onServerChange: (server: ServerConnection.Any) => void
}> = (props) => {
  const language = useLanguage()
  const controller = useServerCollectionController()
  const servers = useServers()

  return (
    <>
      <Show when={!props.title}>
        <SettingsServersHeader title={language.t("settings.tab.servers")} onAddServer={props.onAddServer} />
      </Show>

      <div
        class="settings-tab-body settings-tab-body--sectioned"
        classList={{ "gap-0": !!props.title }}
        data-focus-scope
      >
        <Show when={props.title}>
          <div class="mb-2 flex items-center justify-between">
            <h3 class="settings-section-title">{language.t("settings.desktop.connectableServers")}</h3>
            <AddServerMenu onAddServer={props.onAddServer} device />
          </div>
        </Show>
        <For each={props.title ? props.servers.filter((entry) => !servers.local(entry.connection)) : props.servers}>
          {(entry) => (
            <section
              class="settings-section settings-server-connection"
              data-component="settings-server-connection"
              data-server-hidden={controller.connection.isHidden(entry.key) ? "true" : undefined}
              aria-label={entry.name}
            >
              <SettingsList>
                <ServerConnectionRow
                  entry={entry}
                  onServerChange={props.onServerChange}
                  shellMenu={!props.title}
                  action={entry.key === props.selected ? undefined : `settings-shell:${entry.key}`}
                  desktop={!!props.title}
                />
              </SettingsList>
            </section>
          )}
        </For>
      </div>
    </>
  )
}

function SettingsServersHeader(props: { title: string; onAddServer: () => void }) {
  const language = useLanguage()

  return (
    <div class="settings-tab-header">
      <div class="settings-tab-header-row">
        <div class="flex min-w-0 flex-col gap-1">
          <h2 class="settings-tab-title">{props.title}</h2>
          <span class="text-11-regular text-v2-text-text-muted">{language.t("settings.servers.description")}</span>
        </div>
        <div class="settings-tab-header-actions">
          <AddServerMenu onAddServer={props.onAddServer} />
        </div>
      </div>
    </div>
  )
}

function ServerConnectionRow(props: {
  entry: SettingsServer
  onServerChange?: (server: ServerConnection.Any) => void
  shellMenu?: boolean
  /** Search reveals the row with the default action; the Servers page names the other servers' rows apart. */
  action?: string
  desktop?: boolean
}) {
  const dialog = useDialog()
  const language = useLanguage()
  const controller = useServerCollectionController()
  const health = createMemo(() => controller.collection.health()[props.entry.key])
  const hidden = () => controller.connection.isHidden(props.entry.key)
  const plainSource = () => props.desktop && props.entry.source && !props.entry.source.entry.row

  const edit = (server: ServerConnection.Http) =>
    void dialog.push(() => <DialogServer mode="edit" server={server} onSave={props.onServerChange} />)

  return (
    <Show
      when={!plainSource()}
      fallback={
        <div class="settings-servers-row">
          <div class="settings-servers-lead">
            <span class="relative shrink-0">
              <Icon name="desktop" />
              <span class="absolute bottom-0 end-0">
                <ServerHealthIndicator health={health()} />
              </span>
            </span>
            <div class="settings-servers-copy">
              <bdi class="settings-servers-name truncate" dir="auto">
                {props.entry.name}
              </bdi>
              <span class="settings-servers-meta">
                {health()?.type === "healthy"
                  ? language.t("settings.desktop.online")
                  : props.entry.availability.status === "unreachable"
                    ? language.t("settings.desktop.offline")
                    : language.t("settings.desktop.checking")}
                <Show when={props.entry.source?.entry.label}>{(label) => <> · {label()}</>}</Show>
              </span>
            </div>
          </div>
          <div class="settings-servers-actions">
            <Show when={props.entry.source?.entry.rename}>
              <Button variant="ghost" size="small" onClick={() => props.entry.source?.entry.rename?.()}>
                {language.t("common.rename")}
              </Button>
            </Show>
            <Show when={props.entry.source?.entry.remove}>
              <Button
                variant="ghost-muted"
                size="small"
                onClick={() =>
                  void dialog.push(() => (
                    <RemoveDeviceDialog name={props.entry.name} remove={() => void controller.connection.remove(props.entry.key)} />
                  ))
                }
              >
                {language.t("dialog.server.menu.remove")}
              </Button>
            </Show>
          </div>
        </div>
      }
    >
      <Show
        when={props.entry.source?.entry.row ? props.entry.key : undefined}
        keyed
        fallback={
          <Show when={props.entry.connection}>
            {(server) => (
              <div class="settings-servers-row">
                <div class="settings-servers-lead">
                  <ServerHealthIndicator health={health()} />
                  <div class="settings-servers-copy">
                    <span class="flex min-w-0 items-center gap-1.5">
                      <bdi class="settings-servers-name truncate" dir="auto">
                        {props.entry.name}
                      </bdi>
                      <Show when={hidden()}>
                        <span class="shrink-0 rounded-[3px] border border-v2-border-border-base px-1 py-0.5 text-[9px] leading-none text-v2-text-text-muted">
                          {language.t("settings.servers.hidden")}
                        </span>
                      </Show>
                    </span>
                    <bdi class="settings-servers-meta" dir="ltr">
                      {ServerConnection.http(server())?.url}
                    </bdi>
                  </div>
                </div>
                <div class="settings-servers-actions">
                  <Show when={unauthorizedHttpServer(props.entry.availability)}>
                    {(http) => (
                      <Button size="small" variant="neutral" onClick={() => edit(http())}>
                        {language.t("server.action.authenticate")}
                      </Button>
                    )}
                  </Show>
                  <Show
                    when={props.shellMenu && serverPagesConnection(props.entry.availability)}
                    keyed
                    fallback={<ServerRowMenu server={server()} domain={controller} onEdit={edit} />}
                  >
                    {(ready) => (
                      <ServerRowMenu
                        server={server()}
                        domain={controller}
                        onEdit={edit}
                        shell={createServerShellController(() => ready)}
                        action={props.action ?? "settings-shell"}
                      />
                    )}
                  </Show>
                </div>
              </div>
            )}
          </Show>
        }
      >
        {(key) => <PluginServerRow server={key} controller={controller} />}
      </Show>
    </Show>
  )
}

function RemoveDeviceDialog(props: { name: string; remove: () => void }) {
  const dialog = useDialog()
  const language = useLanguage()

  return (
    <Dialog fit>
      <DialogHeader hideClose>
        <DialogTitleGroup
          title={language.t("settings.desktop.removeDeviceTitle")}
          description={language.t("settings.desktop.removeDeviceDescription", { name: props.name })}
        />
      </DialogHeader>
      <DialogFooter>
        <Button variant="ghost" autofocus onClick={() => dialog.close()}>
          {language.t("common.cancel")}
        </Button>
        <Button
          variant="danger"
          onClick={() => {
            dialog.close()
            props.remove()
          }}
        >
          {language.t("dialog.server.menu.remove")}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}

function ServerShell(props: { server: ServerConnection.Any }) {
  const controller = createServerShellController(() => props.server)

  return <ShellSetting controller={controller} />
}
