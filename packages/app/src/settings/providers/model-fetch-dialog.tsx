import { Button } from "@opencode/ui/button"
import { Badge } from "@opencode/ui/badge"
import { useDialog } from "@opencode/ui/context/dialog"
import { Dialog, DialogBody, DialogHeader, DialogTitleGroup } from "@opencode/ui/dialog"
import { MenuScroll } from "@opencode/ui/menu-scroll"
import { Loader } from "@opencode/ui/loader"
import { Icon } from "@opencode/ui/icon"
import { TextInput } from "@opencode/ui/text-input"
import type { ConfigProvider } from "@opencode/schema/config/provider"
import { createEffect, createMemo, createSignal, For, Show } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { ModelVerification, type ModelVerificationStatus } from "./model-verification"
import "./model-fetch-dialog.css"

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
  const [query, setQuery] = createSignal("")
  let viewport: HTMLDivElement | undefined

  const filtered = createMemo(() => {
    const term = query().trim().toLowerCase()

    return props.models.filter(
      (model) => model.id.toLowerCase().includes(term) || model.name?.toLowerCase().includes(term),
    )
  })

  const selected = createMemo(() =>
    props.models.filter((model) => props.selected.includes(model.id) && !props.added(model.id)),
  )

  const search = (value: string) => {
    if (value === query()) return

    setQuery(value)

    if (viewport) viewport.scrollTop = 0
  }

  createEffect(() => {
    if (!props.open && !dialog.closing) dialog.close()
  })

  return (
    <Dialog
      fit
      size="picker"
      class="settings-model-fetch-dialog"
      containerClass="!w-[min(calc(100vw-32px),560px)] !max-h-[calc(100dvh-32px)]"
    >
      <DialogHeader>
        <DialogTitleGroup title={language.t("settings.providers.custom.models.fetch.title")} />
      </DialogHeader>
      <div class="flex w-full shrink-0 justify-end gap-2 px-5 pb-3">
        <Show when={props.retry}>
          {(retry) => (
            <Button type="button" variant="ghost-muted" size="small" onClick={() => retry()()}>
              {language.t("settings.providers.custom.models.fetch")}
            </Button>
          )}
        </Show>
        <Button type="button" variant="ghost-muted" size="small" onClick={() => dialog.close()}>
          {language.t("common.cancel")}
        </Button>
        <Button type="button" variant="contrast" size="small" disabled={props.disabled} onClick={props.apply}>
          {language.t("settings.providers.custom.models.fetch.apply")}
        </Button>
      </div>
      <div class="w-full shrink-0 px-5 pb-3">
        <TextInput
          type="search"
          appearance="base"
          class="!h-10 !w-full"
          leadingIcon={<Icon name="magnifying-glass" />}
          value={query()}
          onInput={(event) => search(event.currentTarget.value)}
          placeholder={language.t("dialog.model.search.placeholder")}
          aria-label={language.t("dialog.model.search.placeholder")}
          showClearButton={!!query()}
          clearIcon="close"
          clearLabel={language.t("common.clear")}
          onClearClick={() => search("")}
        />
      </div>
      <Show when={selected().length}>
        <div data-scrollable class="flex max-h-[72px] w-full shrink-0 flex-wrap gap-1 overflow-y-auto px-5 pb-3">
          <For each={selected()}>
            {(model) => (
              <Badge class="settings-model-fetch-tag">
                <span class="truncate" title={model.name ?? model.id}>
                  {model.name ?? model.id}
                </span>
              </Badge>
            )}
          </For>
        </div>
      </Show>
      <DialogBody class="!min-h-0 max-h-[400px]">
        <MenuScroll class="min-h-0 w-full" viewportClass="px-5 pb-4" viewportRef={(element) => (viewport = element)}>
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
          <Show when={!props.loading && !props.error && !filtered().length}>
            <p>{language.t("dialog.model.empty")}</p>
          </Show>
          <For each={filtered()}>
            {(model) => (
              <label class="settings-custom-provider-model model-library-choice settings-model-fetch-choice">
                <input
                  type="checkbox"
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
