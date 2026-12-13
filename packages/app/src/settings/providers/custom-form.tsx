import { Button } from "@opencode/ui/button"
import { useDialog } from "@opencode/ui/context/dialog"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitleGroup } from "@opencode/ui/dialog"
import { Field } from "@opencode/ui/field"
import { Icon } from "@opencode/ui/icon"
import { IconButton } from "@opencode/ui/icon-button"
import { Select } from "@opencode/ui/select"
import { TextInput } from "@opencode/ui/text-input"
import { createEffect, createMemo, createSignal, Index, onCleanup, Show, untrack } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { formatServerError } from "@/runtime/server/errors"
import { showToast } from "@/shell/notifications/toast"
import { useProviderAccountActions } from "./account-actions"
import type { CustomProviderInfo } from "./custom"
import {
  createCustomProviderFormState,
  customProviderFormView,
  transitionCustomProviderForm,
  type CustomProviderFormEffect,
  type CustomProviderFormErrors,
  type CustomProviderFormEvent,
  type CustomProviderProtocol,
} from "./custom-form-machine"
import "@/settings/settings.css"

/**
 * Adds a provider to the global configuration, or edits the one it was opened for. A typed API key is stored as a
 * credential after the provider is saved; a key the server refuses leaves the saved provider in place and says so.
 */
type CustomProviderFormProps = {
  directory?: string
  mode: "add" | "edit"
  providerID?: string
  definition?: CustomProviderInfo
  onSaved?: (id: string) => void
}

export function DialogCustomProvider(props: CustomProviderFormProps) {
  const dialog = useDialog()
  const language = useLanguage()

  return (
    <Dialog fit class="settings-custom-provider-dialog">
      <DialogHeader>
        <DialogTitleGroup
          title={language.t(
            props.mode === "add" ? "settings.providers.custom.add.title" : "settings.providers.custom.edit.title",
          )}
        />
      </DialogHeader>
      <CustomProviderForm
        {...props}
        legacy
        onCancel={() => dialog.close()}
        onSaved={(id) => {
          dialog.close()
          props.onSaved?.(id)
        }}
      />
    </Dialog>
  )
}

export function CustomProviderForm(props: CustomProviderFormProps & { onCancel: () => void; legacy?: boolean }) {
  const dialog = useDialog()
  const language = useLanguage()
  const serverSdk = useServerSDK()
  const accountActions = useProviderAccountActions(() => props.directory)

  const [machine, setMachine] = createSignal(
    createCustomProviderFormState({
      mode: props.mode,
      providerID: props.providerID,
      definition: props.definition,
      compact: !props.legacy && props.mode === "add",
    }),
  )

  const view = createMemo(() => customProviderFormView(machine()))
  const compact = () => !props.legacy && props.mode === "add"
  const [advanced, setAdvanced] = createSignal(false)

  createEffect(() => {
    if (view().errors.id || view().errors.package) setAdvanced(true)
  })

  const dispatch = (event: CustomProviderFormEvent) => {
    const previous = untrack(machine)
    const next = transitionCustomProviderForm(previous, event)

    if (next.state !== previous) setMachine(next.state)
    next.effects.forEach(run)
  }

  const run = (effect: CustomProviderFormEffect) => {
    if (effect.type === "catalog.refresh") {
      void accountActions.refresh().catch(() => undefined)

      return
    }

    if (effect.type === "saved") {
      props.onSaved?.(effect.id)

      return
    }

    if (effect.type === "toast.key-failed") {
      showToast({
        title: language.t("settings.providers.custom.toast.keyFailed.title"),
        description: formatServerError(effect.error, language.t),
      })

      return
    }

    const location = props.directory ? { directory: props.directory } : undefined

    void serverSdk.api.experimental.config.update({ providers: { [effect.id]: effect.entry } }).then(
      () =>
        effect.apiKey === undefined
          ? dispatch({ type: "save.succeeded", attempt: effect.attempt })
          : serverSdk.api.integration.connect.key({ integrationID: effect.id, location, key: effect.apiKey }).then(
              () => dispatch({ type: "save.succeeded", attempt: effect.attempt }),
              (error) => dispatch({ type: "save.failed", attempt: effect.attempt, stage: "key", error }),
            ),
      (error) => dispatch({ type: "save.failed", attempt: effect.attempt, stage: "config", error }),
    )
  }

  createEffect(() => {
    if (dialog.closing) dispatch({ type: "disposed" })
  })

  onCleanup(() => dispatch({ type: "disposed" }))

  const protocols = createMemo<{ id: CustomProviderProtocol; label: string }[]>(() => [
    { id: "openai-compatible", label: language.t("settings.providers.custom.protocol.openai-compatible") },
    { id: "anthropic", label: language.t("settings.providers.custom.protocol.anthropic") },
    { id: "google", label: language.t("settings.providers.custom.protocol.google") },
    { id: "custom", label: language.t("settings.providers.custom.protocol.custom") },
  ])

  const error = (key: keyof CustomProviderFormErrors) => (
    <Show when={view().errors[key]}>
      {(message) => (
        <div role="alert" class="settings-custom-provider-error">
          {language.t(message())}
        </div>
      )}
    </Show>
  )

  return (
    <form
      class="settings-custom-provider-form"
      onSubmit={(event) => {
        event.preventDefault()
        dispatch({ type: "submitted" })
      }}
    >
      <DialogBody>
        <div class="settings-custom-provider-body" data-scrollable>
          <Field invalid={view().errors.name !== undefined}>
            <Field.Label>{language.t("settings.providers.custom.name.label")}</Field.Label>
            <TextInput
              class="!w-full"
              appearance="large"
              value={view().draft.name}
              placeholder={language.t("settings.providers.custom.name.placeholder")}
              disabled={view().disabled}
              invalid={view().errors.name !== undefined}
              autocomplete="off"
              spellcheck={false}
              onInput={(event) => dispatch({ type: "field.changed", field: "name", value: event.currentTarget.value })}
            />
            {error("name")}
          </Field>

          <Show when={compact()}>
            <Field invalid={view().errors.baseURL !== undefined}>
              <Field.Label>{language.t("settings.providers.custom.url.label")}</Field.Label>
              <TextInput
                class="!w-full"
                appearance="large"
                value={view().draft.baseURL}
                placeholder={language.t("settings.providers.custom.url.placeholder")}
                disabled={view().disabled}
                invalid={view().errors.baseURL !== undefined}
                autocomplete="off"
                spellcheck={false}
                onInput={(event) =>
                  dispatch({ type: "field.changed", field: "baseURL", value: event.currentTarget.value })
                }
              />
              {error("baseURL")}
            </Field>
            <Field invalid={view().errors.models !== undefined}>
              <Field.Label>{language.t("settings.providerModels.models")}</Field.Label>
              <TextInput
                class="!w-full"
                appearance="large"
                value={view().draft.modelInput}
                placeholder={language.t("settings.providerModels.models.placeholder")}
                disabled={view().disabled}
                invalid={view().errors.models !== undefined}
                autocomplete="off"
                spellcheck={false}
                onInput={(event) => dispatch({ type: "models.changed", value: event.currentTarget.value })}
              />
              {error("models")}
            </Field>
            <button type="button" aria-expanded={advanced()} onClick={() => setAdvanced((value) => !value)}>
              {language.t("settings.providerModels.advanced")}
            </button>
          </Show>

          <Show when={!compact() || advanced()}>
            <Field invalid={view().errors.id !== undefined}>
              <Field.Label>{language.t("settings.providers.custom.id.label")}</Field.Label>
              <Field.Prefix>{language.t("settings.providers.custom.id.description")}</Field.Prefix>
              <TextInput
                class="!w-full"
                appearance="large"
                value={view().draft.id}
                disabled={view().disabled}
                invalid={view().errors.id !== undefined}
                readOnly={props.mode === "edit"}
                autocomplete="off"
                spellcheck={false}
                onInput={(event) => dispatch({ type: "field.changed", field: "id", value: event.currentTarget.value })}
              />
              {error("id")}
            </Field>

            <div class="settings-custom-provider-field">
              <span class="settings-custom-provider-label">
                {language.t("settings.providers.custom.protocol.label")}
              </span>
              <Select
                class="!w-full"
                appearance="large"
                options={protocols()}
                current={protocols().find((option) => option.id === view().draft.protocol)}
                value={(option) => option.id}
                label={(option) => option.label}
                aria-label={language.t("settings.providers.custom.protocol.label")}
                disabled={view().disabled}
                onSelect={(option) => option && dispatch({ type: "protocol.changed", protocol: option.id })}
              />
            </div>

            <Show when={view().draft.protocol === "custom"}>
              <Field invalid={view().errors.package !== undefined}>
                <Field.Label>{language.t("settings.providers.custom.package.label")}</Field.Label>
                <TextInput
                  class="!w-full"
                  appearance="large"
                  value={view().draft.package}
                  placeholder={language.t("settings.providers.custom.package.placeholder")}
                  disabled={view().disabled}
                  invalid={view().errors.package !== undefined}
                  autocomplete="off"
                  spellcheck={false}
                  onInput={(event) =>
                    dispatch({ type: "field.changed", field: "package", value: event.currentTarget.value })
                  }
                />
                {error("package")}
              </Field>
            </Show>
          </Show>

          <Show when={!compact()}>
            <Field invalid={view().errors.baseURL !== undefined}>
              <Field.Label>{language.t("settings.providers.custom.url.label")}</Field.Label>
              <TextInput
                class="!w-full"
                appearance="large"
                value={view().draft.baseURL}
                placeholder={language.t("settings.providers.custom.url.placeholder")}
                disabled={view().disabled}
                invalid={view().errors.baseURL !== undefined}
                autocomplete="off"
                spellcheck={false}
                onInput={(event) =>
                  dispatch({ type: "field.changed", field: "baseURL", value: event.currentTarget.value })
                }
              />
              {error("baseURL")}
            </Field>

            <div class="settings-custom-provider-field">
              <span class="settings-custom-provider-label">{language.t("settings.providers.custom.models.label")}</span>
              <Index each={view().draft.models}>
                {(row, index) => (
                  <div class="settings-custom-provider-model">
                    <TextInput
                      class="min-w-0 flex-1"
                      appearance="large"
                      value={row().id}
                      placeholder={language.t("settings.providers.custom.models.id.placeholder")}
                      aria-label={language.t("settings.providers.custom.models.id.placeholder")}
                      disabled={view().disabled}
                      invalid={view().errors.models !== undefined}
                      autocomplete="off"
                      spellcheck={false}
                      onInput={(event) =>
                        dispatch({
                          type: "model.changed",
                          index,
                          field: "id",
                          value: event.currentTarget.value,
                        })
                      }
                    />
                    <TextInput
                      class="min-w-0 flex-1"
                      appearance="large"
                      value={row().name}
                      placeholder={language.t("settings.providers.custom.models.name.placeholder")}
                      aria-label={language.t("settings.providers.custom.models.name.placeholder")}
                      disabled={view().disabled}
                      autocomplete="off"
                      spellcheck={false}
                      onInput={(event) =>
                        dispatch({
                          type: "model.changed",
                          index,
                          field: "name",
                          value: event.currentTarget.value,
                        })
                      }
                    />
                    <IconButton
                      variant="ghost-muted"
                      size="large"
                      icon={<Icon name="trash" />}
                      aria-label={language.t("settings.providers.custom.models.remove", {
                        model: row().id || language.t("settings.providers.custom.models.id.placeholder"),
                      })}
                      disabled={view().disabled}
                      onClick={() => dispatch({ type: "model.removed", index })}
                    />
                  </div>
                )}
              </Index>
              <Button
                variant="ghost-muted"
                size="normal"
                icon="plus"
                class="self-start"
                disabled={view().disabled}
                onClick={() => dispatch({ type: "model.added" })}
              >
                {language.t("settings.providers.custom.models.add")}
              </Button>
              {error("models")}
            </div>
          </Show>

          <Show when={!compact() || advanced()}>
            <Field>
              <Field.Label>{language.t("settings.providers.custom.key.label")}</Field.Label>
              <Field.Prefix>{language.t("settings.providers.custom.key.description")}</Field.Prefix>
              <TextInput
                class="!w-full"
                appearance="large"
                type="password"
                value={view().draft.apiKey}
                placeholder={language.t("settings.providers.custom.key.placeholder")}
                disabled={view().disabled}
                autocomplete="off"
                spellcheck={false}
                onInput={(event) =>
                  dispatch({ type: "field.changed", field: "apiKey", value: event.currentTarget.value })
                }
              />
            </Field>
          </Show>

          <Show when={view().requestError}>
            {(cause) => (
              <div role="alert" class="settings-custom-provider-error">
                {formatServerError(cause(), language.t)}
              </div>
            )}
          </Show>
        </div>
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="neutral" disabled={view().busy} onClick={props.onCancel}>
          {language.t("common.cancel")}
        </Button>
        <Button type="submit" variant="contrast" disabled={view().busy} aria-busy={view().busy}>
          {language.t(compact() ? "settings.providerModels.submit" : "common.save")}
        </Button>
      </DialogFooter>
    </form>
  )
}
