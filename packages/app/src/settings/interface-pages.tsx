import { createMemo, For, Show, type JSX } from "solid-js"
import { MenuItem } from "@opencode/plugin/gui"
import { Switch } from "@opencode/ui/switch"
import { useLanguage } from "@/runtime/i18n/language"
import { usePluginHost } from "@/runtime/plugin/host"
import { createPluginPages } from "@/runtime/plugin/pages"
import { createPageVisibility } from "@/runtime/plugin/page-visibility"
import "@/settings/settings.css"

export function SettingsInterfacePages(props: { headerAction?: JSX.Element; project?: boolean }) {
  const language = useLanguage()
  const host = usePluginHost()
  const pages = createPluginPages()
  const visibility = createPageVisibility()

  const packs = createMemo(() => [
    ...new Set([
      ...pages.list().map((page) => page.plugin),
      ...host
        .items(MenuItem)
        .flatMap((entry) => (entry.value.menu === "session.panel" ? [entry.plugin] : [])),
    ]),
  ].filter((plugin) => !host.builtin(plugin)))

  const enabled = createMemo(() => packs().filter(visibility.visiblePlugin))

  return (
    <>
      <Show when={!props.project}>
        <div class="settings-tab-header">
          <div class="settings-tab-header-row">
            <h2 class="settings-tab-title">{language.t("settings.desktop.interfacePages")}</h2>
            <div class="settings-tab-header-actions">{props.headerAction}</div>
          </div>
        </div>
      </Show>
      <div class="settings-tab-body settings-tab-body--sectioned !gap-0">
        <Show
          when={!props.project}
          fallback={
            <div class="flex min-h-[52px] items-center justify-between gap-4 border-b border-v2-border-border-base text-14-regular">
              <span>{language.t("settings.desktop.interfacePages")}</span>
              <span class="text-v2-text-text-muted">
                {enabled().length ? enabled().join(", ") : language.t("settings.interfacePages.none")}
              </span>
            </div>
          }
        >
          <For
            each={packs()}
            fallback={
              <p class="settings-interface-intro">{language.t("project.settings.extensions.empty.plugins.title")}</p>
            }
          >
            {(plugin) => (
              <div data-component="settings-row">
                <div data-slot="settings-row-copy">
                  <bdi dir="ltr" data-slot="settings-row-title">
                    {plugin}
                  </bdi>
                </div>
                <div data-slot="settings-row-control">
                  <Switch
                    checked={visibility.visiblePlugin(plugin)}
                    onChange={(checked) => visibility.setPluginVisible(plugin, checked)}
                    hideLabel
                  >
                    {plugin}
                  </Switch>
                </div>
              </div>
            )}
          </For>
        </Show>
      </div>
    </>
  )
}
