import { Button } from "@opencode/ui/button"
import { useDialog } from "@opencode/ui/context/dialog"
import { Dialog, DialogBody, DialogHeader, DialogTitleGroup } from "@opencode/ui/dialog"
import { MenuScroll } from "@opencode/ui/menu-scroll"
import { Loader } from "@opencode/ui/loader"
import type { ConfigProvider } from "@opencode/schema/config/provider"
import { createEffect, For, Show } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { ModelVerification, type ModelVerificationStatus } from "./model-verification"

export function ModelFetchDialog(props: {
  open: boolean
  disabled: boolean
  /** The list is fetching: a spinner stands in for the models. The custom form opens the list only once it loads. */
  loading?: boolean
  error?: string
  models: readonly ConfigProvider.ModelSuggestion[]
  selected: readonly string[]
  added: (id: string) => boolean
  verification?: Readonly<Record<string, ModelVerificationStatus>>
  toggle: (id: string) => void
  apply: () => void
  retry?: () => void
}) {
  const dialog = useDialog()
  const language = useLanguage()

  createEffect(() => {
    if (!props.open && !dialog.closing) dialog.close()
  })

  return (
    <Dialog fit size="picker" containerClass="!w-[min(calc(100vw-32px),560px)] !max-h-[calc(100dvh-32px)]">
      <DialogHeader>
        <DialogTitleGroup title={language.t("settings.providers.custom.models.fetch.title")} />
      </DialogHeader>
      <div class="flex w-full shrink-0 justify-end gap-2 px-4 pb-3">
        <Show when={props.retry}>
          {(retry) => (
            <Button type="button" variant="neutral" size="small" onClick={() => retry()()}>
              {language.t("settings.providers.custom.models.fetch")}
            </Button>
          )}
        </Show>
        <Button type="button" variant="neutral" size="small" onClick={() => dialog.close()}>
          {language.t("common.cancel")}
        </Button>
        <Button type="button" variant="contrast" size="small" disabled={props.disabled} onClick={props.apply}>
          {language.t("settings.providers.custom.models.fetch.apply")}
        </Button>
      </div>
      <DialogBody class="!min-h-0">
        <MenuScroll class="min-h-0 w-full" viewportClass="px-4 pb-4">
          <Show when={props.loading}>
            <div role="status" class="flex items-center gap-2">
              <Loader class="size-4 shrink-0" /> {language.t("common.loading")}
            </div>
          </Show>
          <Show when={props.error}>
            {(message) => (
              <div role="alert" class="settings-custom-provider-error">
                {message()}
              </div>
            )}
          </Show>
          <Show when={!props.loading && !props.error && !props.models.length}>
            <p>{language.t("dialog.model.empty")}</p>
          </Show>
          <For each={props.models}>
            {(model) => (
              <label class="settings-custom-provider-model model-library-choice cursor-pointer rounded px-1 py-1.5">
                <input
                  type="checkbox"
                  class="size-3.5 shrink-0"
                  disabled={props.loading || props.added(model.id)}
                  checked={props.added(model.id) || props.selected.includes(model.id)}
                  onChange={() => props.toggle(model.id)}
                />
                <span class="flex min-w-0 flex-1 flex-col [overflow-wrap:anywhere]">
                  <span class="text-13-regular text-v2-text-text-base">{model.name ?? model.id}</span>
                  <Show when={model.name && model.name !== model.id}>
                    <small class="text-11-regular text-v2-text-text-muted">{model.id}</small>
                  </Show>
                  <ModelVerification status={props.verification?.[model.id]} />
                </span>
                <Show when={props.added(model.id)}>
                  <small class="shrink-0 text-11-regular text-v2-text-text-muted">
                    {language.t("settings.providers.custom.models.fetch.added")}
                  </small>
                </Show>
              </label>
            )}
          </For>
        </MenuScroll>
      </DialogBody>
    </Dialog>
  )
}
