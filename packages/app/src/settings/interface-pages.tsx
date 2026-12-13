import { createMemo, For, Show, type JSX } from "solid-js"
import { Switch } from "@opencode/ui/switch"
import { useLanguage } from "@/runtime/i18n/language"
import { createPluginPages, pluginPageKey } from "@/runtime/plugin/pages"
import { createPageVisibility } from "@/runtime/plugin/page-visibility"
import "@/settings/settings.css"

export function SettingsInterfacePages(props: { headerAction?: JSX.Element; project?: boolean }) {
  const language = useLanguage()
  const pages = createPluginPages()
  const visibility = createPageVisibility()

  const list = createMemo(() =>
    pages.list().map((page) => ({ key: pluginPageKey(page.plugin, page.value.id), title: page.value.title })),
  )

  const enabled = createMemo(() => list().filter((page) => visibility.visible(page.key)))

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
              <span>{language.t("settings.interfacePages.enabled")}</span>
              <span class="text-v2-text-text-muted">
                {enabled().length
                  ? enabled().map((page) => page.title).join(", ")
                  : language.t("settings.interfacePages.none")}
              </span>
            </div>
          }
        >
          <p class="mb-5 text-14-regular text-v2-text-text-muted">
            {language.t("settings.interfacePages.description")}
          </p>
          <For each={list()} fallback={<p class="text-14-regular text-v2-text-text-muted">{language.t("desktop.extensions.empty")}</p>}>
            {(page) => (
              <div class="flex min-h-[52px] items-center justify-between gap-4 border-b border-v2-border-border-base text-14-regular">
                <span>{page.title}</span>
                <Switch checked={visibility.visible(page.key)} onChange={(checked) => visibility.setVisible(page.key, checked)} hideLabel>
                  {page.title}
                </Switch>
              </div>
            )}
          </For>
        </Show>
      </div>
    </>
  )
}
