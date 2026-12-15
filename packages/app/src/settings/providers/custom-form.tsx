import { Button } from "@opencode/ui/button"
import { useDialog } from "@opencode/ui/context/dialog"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitleGroup } from "@opencode/ui/dialog"
import { Field } from "@opencode/ui/field"
import { Icon } from "@opencode/ui/icon"
import { IconButton } from "@opencode/ui/icon-button"
import { Loader } from "@opencode/ui/loader"
import { Select } from "@opencode/ui/select"
import { TextInput } from "@opencode/ui/text-input"
import { createEffect, createMemo, createSignal, Index, onCleanup, Show, untrack } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { useProviderNames } from "@/providers/names"
import { formatServerError } from "@/runtime/server/errors"
import { showToast } from "@/shell/notifications/toast"
import { parameterLibrary } from "./model-parameters"
import { useProviderAccountActions } from "./account-actions"
import type { CustomProviderInfo } from "./custom"
import {
  createCustomProviderFormState,
  customProviderFetchReady,
  customProviderFormView,
  customProviderPreparedEntry,
  transitionCustomProviderForm,
  CUSTOM_PROVIDER_THINKING_LEVELS,
  type CustomProviderFormEffect,
  type CustomProviderFormErrors,
  type CustomProviderFormEvent,
  type CustomProviderProtocol,
  type CustomProviderThinkingLevel,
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

const THINKING_LABEL = {
  none: "model.thinking.level.none",
  low: "model.thinking.level.low",
  medium: "model.thinking.level.medium",
  high: "model.thinking.level.high",
  xhigh: "model.thinking.level.xhigh",
  max: "model.thinking.level.max",
} as const satisfies Record<CustomProviderThinkingLevel, string>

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
        onCancel={() => dialog.close()}
        onSaved={(id) => {
          dialog.close()
          props.onSaved?.(id)
        }}
      />
    </Dialog>
  )
}

export function CustomProviderForm(props: CustomProviderFormProps & { onCancel: () => void }) {
  const dialog = useDialog()
  const language = useLanguage()
  const serverSdk = useServerSDK()
  const names = useProviderNames()
  const [connection, setConnection] = createSignal("")
  const accountActions = useProviderAccountActions(() => props.directory)

  const initial = createCustomProviderFormState({
    mode: props.mode,
    providerID: props.providerID,
    definition: props.definition,
  })

  const [machine, setMachine] = createSignal(initial)

  const view = createMemo(() => customProviderFormView(machine()))

  const dispatch = (event: CustomProviderFormEvent) => {
    const previous = untrack(machine)
    const next = transitionCustomProviderForm(previous, event)

    if (next.state !== previous) setMachine(next.state)
    next.effects.forEach(run)
  }

  const run = (effect: CustomProviderFormEffect) => {
    if (effect.type === "discover") {
      void serverSdk.api.experimental.model
        .discover(
          {
            providerID: effect.draft.id.trim(),
            location: props.directory ? { directory: props.directory } : undefined,
            baseURL: effect.draft.baseURL.trim(),
            apiKey: effect.draft.apiKey.trim() || undefined,
            protocol: effect.draft.protocol,
          },
          { signal: AbortSignal.timeout(15_000) },
        )
        .then(
          (result) => dispatch({ type: "models.fetch.succeeded", attempt: effect.attempt, models: result.data }),
          (error) => dispatch({ type: "models.fetch.failed", attempt: effect.attempt, error }),
        )

      return
    }

    if (effect.type === "suggest") {
      void serverSdk.api.experimental.model
        .suggest(
          {
            providerID: effect.providerID,
            id: effect.id,
            location: props.directory ? { directory: props.directory } : undefined,
          },
          { signal: AbortSignal.timeout(15_000) },
        )
        .then(
          (result) => dispatch({ type: "model.suggested", id: effect.id, parameters: result.data }),
          () => undefined,
        )

      return
    }

    if (effect.type === "catalog.refresh") {
      void accountActions.refresh().catch(() => undefined)

      return
    }

    if (effect.type === "saved") {
      if (props.mode === "add" || props.definition?.name !== view().draft.name) names.save(effect.id, view().draft.name)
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

    void Promise.all([
      serverSdk.api.config
        .get(location ? { location } : undefined, { signal: AbortSignal.timeout(15_000) })
        .then(parameterLibrary, () => effect.library),
      Promise.all(
        effect.draft.models.map(async (row) => {
          const id = row.id.trim()

          const result = await serverSdk.api.experimental.model
            .suggest({ providerID: effect.id, id, location }, { signal: AbortSignal.timeout(15_000) })
            .catch(() => undefined)

          return [id, result?.data ?? effect.suggestions[id]] as const
        }),
      ),
    ])
      .then(([library, suggestions]) =>
        serverSdk.api.experimental.config.update({
          providers: { [effect.id]: customProviderPreparedEntry(effect, library, Object.fromEntries(suggestions)) },
          experimental: { model_list: { [effect.id]: effect.visibility } },
        }),
      )
      .then(
        () =>
          effect.apiKey === undefined
            ? dispatch({ type: "save.succeeded", attempt: effect.attempt })
            : serverSdk.api.integration.connect
                .key({
                  integrationID: effect.id,
                  location,
                  key: effect.apiKey,
                  label: connection().trim() || undefined,
                })
                .then(
                  () => dispatch({ type: "save.succeeded", attempt: effect.attempt }),
                  (error) => dispatch({ type: "save.failed", attempt: effect.attempt, stage: "key", error }),
                ),
        (error) => dispatch({ type: "save.failed", attempt: effect.attempt, stage: "config", error }),
      )
  }

  void serverSdk.api.config.get(props.directory ? { location: { directory: props.directory } } : undefined).then(
    (entries) => dispatch({ type: "library.loaded", library: parameterLibrary(entries) }),
    () => undefined,
  )

  createEffect(() => {
    if (dialog.closing) dispatch({ type: "disposed" })
  })

  onCleanup(() => dispatch({ type: "disposed" }))

  const protocols = createMemo<{ id: CustomProviderProtocol; label: string }[]>(() => [
    { id: "openai", label: language.t("settings.providers.custom.protocol.chatCompletions") },
    { id: "openai-responses", label: language.t("settings.providers.custom.protocol.responses") },
    { id: "anthropic", label: language.t("settings.providers.custom.protocol.anthropicMessages") },
    { id: "google", label: language.t("settings.providers.custom.protocol.googleGemini") },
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

  const modelName = (index: number) => {
    const row = view().draft.models[index]

    return row?.id.trim() || row?.name.trim() || String(index + 1)
  }

  const modelPresent = (id: string) => view().draft.models.some((row) => row.id.trim() === id)

  const fetchReady = () =>
    !view().disabled &&
    customProviderFetchReady(view().draft, initial.mode === "edit" ? initial.draft.baseURL : undefined)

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
          <div class="settings-custom-provider-grid">
            <Field invalid={view().errors.name !== undefined}>
              <Field.Label>{language.t("settings.providers.custom.form.name.label")}</Field.Label>
              <TextInput
                class="!w-full"
                appearance="large"
                value={view().draft.name}
                placeholder={language.t("settings.providers.custom.name.placeholder")}
                disabled={view().disabled}
                invalid={view().errors.name !== undefined}
                autocomplete="off"
                spellcheck={false}
                onInput={(event) =>
                  dispatch({ type: "field.changed", field: "name", value: event.currentTarget.value })
                }
              />
              {error("name")}
            </Field>

            <div class="settings-custom-provider-field">
              <span class="settings-custom-provider-label">
                {language.t("settings.providers.custom.form.protocol.label")}
              </span>
              <Select
                class="!w-full"
                appearance="large"
                options={protocols()}
                current={protocols().find((option) => option.id === view().draft.protocol)}
                value={(option) => option.id}
                label={(option) => option.label}
                aria-label={language.t("settings.providers.custom.form.protocol.label")}
                disabled={view().disabled}
                onSelect={(option) => option && dispatch({ type: "protocol.changed", protocol: option.id })}
              />
            </div>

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

            <Field invalid={view().errors.apiKey !== undefined}>
              <Field.Label>{language.t("settings.providers.custom.key.label")}</Field.Label>
              <TextInput
                class="!w-full"
                appearance="large"
                type="password"
                value={view().draft.apiKey}
                placeholder={language.t("settings.providers.custom.key.placeholder")}
                disabled={view().disabled}
                invalid={view().errors.apiKey !== undefined}
                autocomplete="off"
                spellcheck={false}
                onInput={(event) =>
                  dispatch({ type: "field.changed", field: "apiKey", value: event.currentTarget.value })
                }
              />
              <Field.Suffix>{language.t("settings.providers.custom.key.description")}</Field.Suffix>
              {error("apiKey")}
            </Field>
          </div>

          <Show when={view().draft.apiKey.trim()}>
            <Field>
              <Field.Label>{language.t("settings.providers.account.name")}</Field.Label>
              <TextInput
                class="!w-full"
                autocomplete="off"
                dir="auto"
                maxLength={64}
                value={connection()}
                disabled={view().disabled}
                onInput={(event) => setConnection(event.currentTarget.value)}
              />
            </Field>
          </Show>

          <div class="settings-custom-provider-field">
            <div class="flex w-full items-center justify-between gap-2">
              <span class="settings-custom-provider-label">{language.t("settings.providers.custom.models.label")}</span>
              <Button
                variant="neutral"
                size="small"
                icon="refresh"
                class="settings-provider-fetch"
                disabled={!fetchReady()}
                title={language.t(
                  fetchReady()
                    ? "settings.providers.custom.models.fetch"
                    : !view().draft.baseURL.trim()
                      ? "settings.providerModels.urlRequired"
                      : !view().draft.apiKey.trim()
                        ? "settings.providers.custom.error.keyRequired"
                        : "settings.providers.custom.error.urlInvalid",
                )}
                onClick={() => dispatch({ type: view().fetch ? "models.fetch.cancelled" : "models.fetch.opened" })}
              >
                {language.t("settings.providers.custom.models.fetch")}
              </Button>
            </div>

            <Show when={view().fetch}>
              {(fetch) => (
                <section
                  class="flex w-full flex-col gap-2 rounded-lg border border-v2-border-border-base bg-v2-background-bg-layer-01 p-3"
                  aria-label={language.t("settings.providers.custom.models.fetch.title")}
                >
                  <Show when={fetch().status === "loading"}>
                    <div role="status" class="flex items-center gap-2">
                      <Loader class="size-4 shrink-0" /> {language.t("common.loading")}
                    </div>
                  </Show>
                  <Show when={fetch().status === "failed"}>
                    <div role="alert">{language.t("settings.providers.custom.models.fetch.failed")}</div>
                  </Show>
                  <div class="model-library-results flex flex-col" data-scrollable>
                    <Index
                      each={(() => {
                        const value = fetch()

                        return value.status === "ready" ? value.models : []
                      })()}
                    >
                      {(model) => (
                        <label class="settings-custom-provider-model cursor-pointer rounded px-1 py-1.5">
                          <input
                            type="checkbox"
                            class="size-3.5 shrink-0"
                            disabled={view().disabled || modelPresent(model().id)}
                            checked={(() => {
                              const value = fetch()

                              return value.status === "ready" && value.selected.includes(model().id)
                            })()}
                            onChange={() => dispatch({ type: "models.fetch.toggled", id: model().id })}
                          />
                          <span class="flex min-w-0 flex-1 flex-col">
                            <span class="truncate text-13-regular text-v2-text-text-base">
                              {model().name ?? model().id}
                            </span>
                            <Show when={model().name && model().name !== model().id}>
                              <small class="truncate text-11-regular text-v2-text-text-muted">{model().id}</small>
                            </Show>
                          </span>
                          <Show when={modelPresent(model().id)}>
                            <small class="shrink-0 text-11-regular text-v2-text-text-muted">
                              {language.t("settings.providers.custom.models.fetch.added")}
                            </small>
                          </Show>
                        </label>
                      )}
                    </Index>
                  </div>
                  <div class="flex justify-end gap-2">
                    <Button variant="neutral" size="small" onClick={() => dispatch({ type: "models.fetch.cancelled" })}>
                      {language.t("common.cancel")}
                    </Button>
                    <Button
                      variant="contrast"
                      size="small"
                      disabled={
                        view().disabled ||
                        (() => {
                          const value = fetch()

                          return value.status !== "ready" || value.selected.length === 0
                        })()
                      }
                      onClick={() => dispatch({ type: "models.fetch.applied" })}
                    >
                      {language.t("settings.providers.custom.models.fetch.apply")}
                    </Button>
                  </div>
                </section>
              )}
            </Show>

            <Index each={view().draft.models}>
              {(row, index) => (
                <div class="settings-custom-provider-model-row">
                  <div class="settings-custom-provider-model-fields">
                    <div class="settings-custom-provider-config-field">
                      <span>{language.t("settings.providers.custom.models.id.placeholder")}</span>
                      <TextInput
                        class="!w-full"
                        appearance="large"
                        value={row().id}
                        placeholder={language.t("settings.providers.custom.models.id.placeholder")}
                        aria-label={language.t("settings.providers.custom.models.id.placeholder")}
                        disabled={view().disabled}
                        invalid={view().rowErrors[index] !== undefined}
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
                    </div>
                    <div class="settings-custom-provider-config-field settings-custom-provider-config-field--narrow">
                      <span>{language.t("model.details.output")}</span>
                      <TextInput
                        class="!w-full"
                        appearance="large"
                        type="number"
                        min="1"
                        step="1"
                        numeric
                        value={row().output}
                        aria-label={language.t("model.details.output")}
                        disabled={view().disabled}
                        onInput={(event) =>
                          dispatch({ type: "model.changed", index, field: "output", value: event.currentTarget.value })
                        }
                      />
                    </div>
                    <div class="settings-custom-provider-config-field">
                      <span>{language.t("settings.providers.custom.name.label")}</span>
                      <TextInput
                        class="!w-full"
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
                    </div>
                    <div class="settings-custom-provider-config-field settings-custom-provider-config-field--narrow">
                      <span>{language.t("settings.providers.custom.models.context.label")}</span>
                      <TextInput
                        class="!w-full"
                        appearance="large"
                        type="number"
                        min="1"
                        step="1"
                        numeric
                        value={row().context}
                        placeholder={language.t("settings.providers.custom.models.context.placeholder")}
                        aria-label={language.t("settings.providers.custom.models.context.aria", {
                          model: modelName(index),
                        })}
                        disabled={view().disabled}
                        autocomplete="off"
                        onInput={(event) =>
                          dispatch({
                            type: "model.changed",
                            index,
                            field: "context",
                            value: event.currentTarget.value,
                          })
                        }
                      />
                    </div>
                    <IconButton
                      variant="ghost-muted"
                      size="large"
                      class="shrink-0"
                      icon={<Icon name="trash" />}
                      aria-label={language.t("settings.providers.custom.models.remove", { model: modelName(index) })}
                      disabled={view().disabled}
                      onClick={() => dispatch({ type: "model.removed", index })}
                    />
                  </div>
                  <div
                    class="settings-custom-provider-levels"
                    role="group"
                    aria-label={language.t("model.details.input")}
                  >
                    <span>{language.t("model.details.input")}</span>
                    <Index each={["text", "image", "audio", "video", "pdf"] as const}>
                      {(input) => (
                        <label>
                          <input
                            type="checkbox"
                            class="size-3.5"
                            checked={row().input.includes(input())}
                            disabled={view().disabled}
                            onChange={() => dispatch({ type: "model.input.toggled", index, input: input() })}
                          />
                          {language.t(`model.details.input.${input()}`)}
                        </label>
                      )}
                    </Index>
                  </div>
                  <div
                    class="settings-custom-provider-levels"
                    role="group"
                    aria-label={language.t("settings.providers.custom.models.thinking.aria", {
                      model: modelName(index),
                    })}
                  >
                    <span>{language.t("settings.providers.custom.models.thinking.label")}</span>
                    <Index each={CUSTOM_PROVIDER_THINKING_LEVELS}>
                      {(level) => (
                        <label>
                          <input
                            type="checkbox"
                            class="size-3.5"
                            value={level()}
                            checked={row().levels.includes(level())}
                            disabled={view().disabled}
                            onChange={() => dispatch({ type: "model.level.toggled", index, level: level() })}
                          />
                          {language.t(THINKING_LABEL[level()])}
                        </label>
                      )}
                    </Index>
                  </div>
                  <Show when={view().rowErrors[index]}>
                    {(message) => (
                      <div role="alert" class="settings-custom-provider-error">
                        {language.t(message())}
                      </div>
                    )}
                  </Show>
                </div>
              )}
            </Index>

            <Button
              variant="ghost-muted"
              size="normal"
              icon="plus"
              class="settings-provider-add-model"
              disabled={view().disabled}
              onClick={() => dispatch({ type: "model.added" })}
            >
              {language.t("settings.providers.custom.models.add")}
            </Button>
          </div>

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
          {language.t(props.mode === "add" ? "settings.providerModels.submit" : "common.save")}
        </Button>
      </DialogFooter>
    </form>
  )
}
