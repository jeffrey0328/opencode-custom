import { Button } from "@opencode/ui/button"
import { DialogBody, DialogFooter } from "@opencode/ui/dialog"
import { Field } from "@opencode/ui/field"
import { Loader } from "@opencode/ui/loader"
import { TextInput } from "@opencode/ui/text-input"
import { createMemo, Show } from "solid-js"
import { createStore } from "solid-js/store"
import { useIntegrations } from "@/providers/catalog/integrations"
import { useProviderNames } from "@/providers/names"
import { createProviderDialogController } from "@/providers/connect/controller"
import { useLanguage } from "@/runtime/i18n/language"
import "@/settings/settings.css"

type NameError = "settings.providers.custom.error.nameRequired"

/**
 * Adds a connection for a preset provider from the settings page itself. The provider's name is fixed; the
 * connection gets a display name and an API key. It reuses the connect dialog's machine and controller, starting
 * directly on the key method so no interactive sign-in is needed.
 */
export function PresetProviderForm(props: {
  directory?: string
  providerID: string
  onConnected: (providerID: string) => void
}) {
  const language = useLanguage()
  const names = useProviderNames()
  const integrations = useIntegrations(() => props.directory)
  const [form, setForm] = createStore<{ label: string; apiKey: string; nameError?: NameError }>({
    label: language.t("common.default") ?? "",
    apiKey: "",
  })

  const controller = createProviderDialogController({
    directory: props.directory,
    standalone: true,
    embedded: true,
    keyOnly: true,
    // Adding a new account is complete once the key saves; a follow-up model choice belongs to the model picker.
    returnToPicker: true,
    selected: () => props.providerID,
    onSelect: () => undefined,
    connectionName: () => form.label.trim() || undefined,
    onConnected: (provider) => props.onConnected(provider),
  })

  const view = controller.view
  const connect = () => view().connect
  const service = createMemo(() => {
    const name = integrations.list().find((item) => item.id === props.providerID)?.name ?? controller.providerName()

    return names.label(props.providerID, name || props.providerID)
  })
  const loading = () => !connect() || connect()?.status === "loading" || connect()?.screen === "busy"
  const ready = () => connect()?.screen === "key" && !connect()?.submitting
  const apiError = () => {
    const failure = connect()?.entryError

    if (!failure) return

    if (failure.type === "rejected") return failure.message

    return language.t("provider.connect.apiKey.required")
  }
  const failed = () => (connect()?.screen === "failed" ? connect()?.error : undefined)

  const submit = (event: SubmitEvent) => {
    event.preventDefault()

    if (!ready()) return
    if (!form.label.trim()) {
      setForm("nameError", "settings.providers.custom.error.nameRequired")
      return
    }

    setForm("nameError", undefined)
    controller.input({ type: "entry.submitted", value: form.apiKey })
  }

  return (
    <form class="settings-custom-provider-form" onSubmit={submit}>
      <DialogBody>
        <div class="settings-custom-provider-body" data-scrollable>
          <div class="settings-custom-provider-field">
            <span class="settings-custom-provider-label">{language.t("model.tooltip.provider")}</span>
            <span class="settings-provider-field-value">{service()}</span>
          </div>

          <Field invalid={form.nameError !== undefined}>
            <Field.Label>{language.t("settings.providers.connection.displayName")}</Field.Label>
            <TextInput
              class="!w-full"
              appearance="large"
              value={form.label}
              dir="auto"
              maxLength={64}
              disabled={!!connect()?.submitting}
              invalid={form.nameError !== undefined}
              autocomplete="off"
              spellcheck={false}
              onInput={(event) => {
                setForm({ label: event.currentTarget.value, nameError: undefined })
              }}
            />
            <Show when={form.nameError}>
              {(message) => (
                <div role="alert" class="settings-custom-provider-error">
                  {language.t(message())}
                </div>
              )}
            </Show>
          </Field>

          <Field invalid={apiError() !== undefined}>
            <Field.Label>{language.t("settings.providers.custom.key.label")}</Field.Label>
            <Field.Prefix>{language.t("settings.providers.custom.key.description")}</Field.Prefix>
            <TextInput
              class="!w-full"
              appearance="large"
              type="password"
              value={form.apiKey}
              placeholder={language.t("provider.connect.apiKey.placeholder")}
              disabled={!!connect()?.submitting}
              invalid={apiError() !== undefined}
              autocomplete="off"
              spellcheck={false}
              onInput={(event) => setForm("apiKey", event.currentTarget.value)}
            />
            <Show when={apiError()}>
              {(message) => (
                <div role="alert" class="settings-custom-provider-error">
                  {message()}
                </div>
              )}
            </Show>
          </Field>

          <Show when={loading()}>
            <div class="flex items-center gap-2 text-13-regular text-v2-text-text-muted" role="status">
              <Loader class="size-4 shrink-0" />
              {language.t("common.loading")}
            </div>
          </Show>

          <Show when={failed()}>
            {(message) => (
              <div class="flex items-center justify-between gap-2">
                <div role="alert" class="settings-custom-provider-error">
                  {message()}
                </div>
                <Button
                  type="button"
                  variant="ghost-muted"
                  size="small"
                  onClick={() => controller.input({ type: "retry" })}
                >
                  {language.t("common.retry")}
                </Button>
              </div>
            )}
          </Show>
        </div>
      </DialogBody>
      <DialogFooter>
        <Button type="submit" variant="contrast" disabled={!ready()} aria-busy={!!connect()?.submitting}>
          {connect()?.submitting && <Loader class="size-4 shrink-0" />}
          {language.t("settings.providerModels.submit")}
        </Button>
      </DialogFooter>
    </form>
  )
}
