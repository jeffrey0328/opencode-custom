import { Button } from "@opencode/ui/button"
import { useDialog } from "@opencode/ui/context/dialog"
import { Dialog, DialogFooter, DialogHeader, DialogTitleGroup } from "@opencode/ui/dialog"
import { Loader } from "@opencode/ui/loader"
import { Switch } from "@opencode/ui/switch"
import { TextInput } from "@opencode/ui/text-input"
import type { ConfigEntry } from "@opencode/client/promise"
import type { ConfigProvider } from "@opencode/schema/config/provider"
import { createEffect, createMemo, createSignal, For, on, onCleanup, Show, untrack } from "solid-js"
import { createStore, reconcile } from "solid-js/store"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { formatServerError } from "@/runtime/server/errors"
import { thinkingLevelLabelKey } from "@/providers/models/thinking-menu"
import type { useModels } from "@/providers/models/models"
import { connectionModels, modelList, modelParameters, parameterLibrary } from "./model-parameters"
import { customProviderDefinition } from "./custom"
import {
  transitionLibrary,
  unverifiedModels,
  type LibraryEvent,
  type LibraryOperation,
  type LibraryState,
} from "./model-library-machine"
import { ModelVerification, modelDiscoveryReason, type ModelVerificationStatus } from "./model-verification"
import { ModelFetchDialog } from "./model-fetch-dialog"
import { ModelContextSlider } from "./model-context-slider"
import { isValidContext } from "./model-context-scale"

type Parameters = ConfigProvider.ModelParameters

type Suggestion = ConfigProvider.ModelSuggestion

type Draft = { id: string; name: string; context: string; output: string; input: string[]; levels: string[] }

const levels = ["low", "medium", "high", "xhigh", "max"] as const

const levelKeys = {
  low: "model.thinking.level.low",
  medium: "model.thinking.level.medium",
  high: "model.thinking.level.high",
  xhigh: "model.thinking.level.xhigh",
  max: "model.thinking.level.max",
} as const

function draft(id = "", parameters: Parameters = {}): Draft {
  return {
    id,
    name: parameters.name ?? "",
    context: parameters.context?.toString() ?? "",
    output: parameters.output?.toString() ?? "",
    input: [...(parameters.input ?? [])],
    levels: [...(parameters.levels ?? [])],
  }
}

function parameters(value: Draft, inputEdited: boolean, levelsEdited: boolean): Parameters {
  return {
    name: value.name.trim() || undefined,
    context: value.context ? Number(value.context) : undefined,
    output: value.output ? Number(value.output) : undefined,
    input: inputEdited ? value.input : undefined,
    levels: levelsEdited ? value.levels : undefined,
  }
}

export function ModelLibrary(props: {
  directory?: string
  providerID?: string
  credentialID?: string
  entries: readonly ConfigEntry[]
  catalog?: ReturnType<ReturnType<typeof useModels>["listed"]>
  refresh: () => void
}) {
  const language = useLanguage()
  const dialog = useDialog()
  const sdk = useServerSDK()
  const library = createMemo(() => parameterLibrary(props.entries))

  const scoped = createMemo(() =>
    props.providerID ? connectionModels(props.entries, props.credentialID, props.providerID) : undefined,
  )

  const list = createMemo(() =>
    props.providerID ? (scoped()?.list ?? modelList(props.entries)[props.providerID] ?? {}) : {},
  )

  const configuredModels = createMemo(() =>
    props.providerID
      ? scoped()
        ? scoped()?.models
        : customProviderDefinition(props.entries, props.providerID)?.models
      : undefined,
  )

  const readonly = (id: string) => props.catalog?.some((item) => item.id === id && item.builtinFree) ?? false
  const added = (id: string) => readonly(id) || Object.hasOwn(list(), id) || Object.hasOwn(configuredModels() ?? {}, id)
  const [machine, setMachine] = createSignal<LibraryState>({ status: "idle", next: 1 })

  const [form, setForm] = createStore<{
    editing: boolean
    existing: boolean
    value: Draft
    inputEdited: boolean
    levelsEdited: boolean
    contextEdited: boolean
    suggestions: Suggestion[]
    selected: string[]
    fetchOpen: boolean
    verification: Record<string, ModelVerificationStatus>
  }>({
    editing: false,
    existing: false,
    value: draft(),
    inputEdited: false,
    levelsEdited: false,
    contextEdited: false,
    suggestions: [],
    selected: [],
    fetchOpen: false,
    verification: {},
  })

  const [builtin, setBuiltin] = createSignal<Parameters>()

  const busy = () => {
    const current = machine()

    return current.status === "running" && current.operation.type !== "suggest"
  }

  const error = () => {
    const current = machine()

    return current.status === "idle" ? current.error : undefined
  }

  const location = () => (props.directory ? { directory: props.directory } : undefined)
  const runs = new Map<number, ReturnType<typeof setTimeout>>()
  const controllers = new Map<number, AbortController>()
  let suggestTimer: ReturnType<typeof setTimeout> | undefined

  const suggest = () => {
    clearTimeout(suggestTimer)
    suggestTimer = setTimeout(() => {
      const id = form.value.id.trim()

      if (id && props.providerID) start({ type: "suggest", providerID: props.providerID, id })
    }, 350)
  }

  const dispatch = (event: LibraryEvent) => {
    const previous = untrack(machine)
    const next = transitionLibrary(previous, event)

    if (previous !== next) setMachine(next)

    return next
  }

  const start = (operation: LibraryOperation, target = { credentialID: props.credentialID }) => {
    const state = dispatch({ type: "start", operation })

    if (state.status !== "running" || state.operation !== operation) return
    const attempt = state.attempt
    const controller = new AbortController()
    controllers.set(attempt, controller)

    if (operation.type !== "models.resolve") {
      runs.set(
        attempt,
        setTimeout(() => {
          controller.abort()
          dispatch({ type: "timeout", attempt })
        }, 30000),
      )
    }

    const task = async () => {
      if (operation.type === "discover") {
        const signal = AbortSignal.timeout(15_000)

        const result = await sdk.api.experimental.model
          .discover(
            { providerID: operation.providerID, credentialID: target.credentialID, location: location() },
            { signal: AbortSignal.any([controller.signal, signal]) },
          )
          .catch((error) => {
            if (signal.aborted) throw { kind: "model_discovery", field: "timeout" }
            throw error
          })

        return { type: "discover" as const, data: result.data }
      }

      if (operation.type === "suggest") {
        const result = await sdk.api.experimental.model.suggest(
          { providerID: operation.providerID, id: operation.id, location: location() },
          { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]) },
        )

        return { type: "suggest" as const, data: result.data }
      }

      if (operation.type === "models.save") {
        await sdk.api.experimental.config.update({
          experimental: {
            model_credential: target.credentialID,
            model_list: { [operation.providerID]: operation.models },
          },
        })

        return
      }

      if (operation.type === "models.delete") {
        await sdk.api.experimental.config.update({
          experimental: {
            model_credential: target.credentialID,
            model_list: { [operation.providerID]: { [operation.id]: null } },
          },
        })

        return
      }

      if (operation.type === "models.resolve") {
        const models: Array<readonly [string, ConfigProvider.ModelEntry]> = []

        for (const [id, item] of Object.entries(operation.models)) {
          setForm("verification", id, "checking")

          const signal = AbortSignal.timeout(15_000)

          const verification = await sdk.api.experimental.model
            .verify(
              { providerID: operation.providerID, id, credentialID: target.credentialID, location: location() },
              { signal: AbortSignal.any([controller.signal, signal]) },
            )
            .then(
              (response) => response.data?.status ?? "failed",
              () => (signal.aborted ? ("timeout" as const) : ("failed" as const)),
            )

          const active = untrack(machine)

          if (active.status !== "running" || active.attempt !== attempt) return

          setForm("verification", id, verification)

          if (verification !== "ok") continue

          const result = await sdk.api.experimental.model
            .suggest(
              { providerID: operation.providerID, id, location: location() },
              { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]) },
            )
            .then(
              (response) => response.data,
              () => undefined,
            )

          if (controller.signal.aborted) return
          models.push([
            id,
            {
              visible: item.visible,
              parameters: modelParameters(item.manual, item.personal, item.discovered, result),
            },
          ])
        }

        const active = untrack(machine)

        if (active.status !== "running" || active.attempt !== attempt) return

        if (models.length) {
          await sdk.api.experimental.config.update(
            {
              experimental: {
                model_credential: target.credentialID,
                model_list: { [operation.providerID]: Object.fromEntries(models) },
              },
            },
            { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]) },
          )
        }

        return { type: "resolved" as const, failed: unverifiedModels(Object.keys(operation.models), form.verification) }
      }

      await sdk.api.experimental.config.update({
        experimental: { model_parameters: { [operation.id]: operation.parameters } },
      })
    }

    void Promise.try(task)
      .then(
        (result) => {
          const active = untrack(machine)

          if (
            operation.type === "models.save" ||
            operation.type === "models.delete" ||
            operation.type === "models.resolve" ||
            operation.type === "library.save"
          )
            props.refresh()

          if (active.status !== "running" || active.attempt !== attempt) return

          if (result?.type === "discover") {
            setForm({ suggestions: result.data, selected: [], fetchOpen: true })
            setForm("verification", reconcile({}))
          }

          if (result?.type === "suggest" && operation.type === "suggest" && form.value.id.trim() === operation.id)
            setBuiltin(result.data)

          if (
            operation.type === "models.save" ||
            operation.type === "models.delete" ||
            (operation.type === "models.resolve" && result?.type === "resolved" && !result.failed.length) ||
            operation.type === "library.save"
          )
            setForm({ editing: false, fetchOpen: false })

          if (result?.type === "resolved" && result.failed.length) setForm("selected", result.failed)
          dispatch({ type: "success", attempt })
        },
        (cause) => dispatch({ type: "failure", attempt, error: cause }),
      )
      .finally(() => {
        clearTimeout(runs.get(attempt))
        runs.delete(attempt)
        controllers.delete(attempt)
      })
  }

  createEffect(
    on(
      () => [props.providerID, props.credentialID] as const,
      () => {
        const current = untrack(machine)
        const next = dispatch({ type: "connection.changed" })

        if (current.status === "running" && next !== current) controllers.get(current.attempt)?.abort()
        setForm({ editing: false, fetchOpen: false, suggestions: [], selected: [] })
        setForm("verification", reconcile({}))
      },
      { defer: true },
    ),
  )

  onCleanup(() => {
    dispatch({ type: "dispose" })
    controllers.forEach((controller) => controller.abort())
    runs.forEach(clearTimeout)
    clearTimeout(suggestTimer)
  })

  const rows = createMemo(() => {
    if (scoped()) {
      const known = new Map(Object.entries(configuredModels() ?? {}).map(([id, item]) => [id, item.name ?? id]))
      Object.entries(list()).forEach(([id, item]) => known.set(id, item.parameters?.name ?? known.get(id) ?? id))

      return [...known].map(([id, name]) => ({ id, name, entry: list()[id] }))
    }

    const known = new Map((props.catalog ?? []).map((item) => [item.id, item.name]))
    Object.entries(configuredModels() ?? {}).forEach(([id, item]) => known.set(id, item.name ?? known.get(id) ?? id))
    Object.entries(list()).forEach(([id, item]) => known.set(id, item.parameters?.name ?? known.get(id) ?? id))

    return [...known].map(([id, name]) => ({ id, name, entry: list()[id] }))
  })

  const metadata = (id: string, name: string, value: Parameters, item?: NonNullable<typeof props.catalog>[number]) => {
    const context = value.context ?? item?.limit?.context
    const strengths = value.levels ?? Object.keys(item?.variants ?? {}).filter((level) => level !== "thinking")

    const thinking = strengths
      .filter((level) => level !== "none")
      .map((level) => {
        const key = thinkingLevelLabelKey(level)

        return key ? language.t(key) : level
      })
      .join(", ")

    return [
      id !== name ? id : "",
      context ? `${language.t("settings.providers.custom.models.context.label")} ${context}` : "",
      thinking ? `${language.t("model.thinking.label")}: ${thinking}` : "",
    ]
      .filter(Boolean)
      .join(" · ")
  }

  const fallback = () => modelParameters(undefined, library()[form.value.id.trim()], undefined, builtin())

  const configured = (id: string): Parameters | undefined => {
    if (!props.providerID) return
    const model = configuredModels()?.[id]

    if (!model) return
    const reasoning = model.capabilities?.reasoning

    return {
      name: model.name,
      context: model.limit?.context,
      output: model.limit?.output,
      input: model.capabilities?.input,
      levels: reasoning
        ? reasoning.supported
          ? [...(reasoning.toggle ? ["none"] : []), ...(reasoning.effort ?? [])]
          : []
        : undefined,
    }
  }

  const open = (id = "", value?: Parameters) => {
    clearTimeout(suggestTimer)
    setBuiltin(undefined)
    setForm({
      editing: true,
      existing: !!id,
      value: draft(id, value),
      inputEdited: value?.input !== undefined,
      levelsEdited: value?.levels !== undefined,
      contextEdited: false,
      fetchOpen: false,
    })
    setForm("verification", reconcile({}))

    if (id && props.providerID) start({ type: "suggest", providerID: props.providerID, id })
  }

  const save = () => {
    clearTimeout(suggestTimer)
    const id = form.value.id.trim()

    if (
      !id ||
      readonly(id) ||
      !isValidContext(form.value.context) ||
      (form.value.output && (!Number.isSafeInteger(Number(form.value.output)) || Number(form.value.output) <= 0))
    )
      return
    const manual = parameters(form.value, form.inputEdited, form.levelsEdited)

    if (!props.providerID) return start({ type: "library.save", id, parameters: manual })
    start({
      type: "models.resolve",
      providerID: props.providerID,
      models: {
        [id]: {
          visible: list()[id]?.visible ?? true,
          manual: modelParameters(
            manual,
            form.contextEdited && !form.value.context
              ? { ...list()[id]?.parameters, context: undefined }
              : list()[id]?.parameters,
            form.contextEdited && !form.value.context ? { ...configured(id), context: undefined } : configured(id),
            undefined,
          ),
          personal: library()[id],
        },
      },
    })
  }

  const toggle = (value: string) => {
    const current = form.levelsEdited ? form.value.levels : (fallback().levels ?? [])
    setForm("value", "levels", current.includes(value) ? current.filter((item) => item !== value) : [...current, value])
    setForm("levelsEdited", true)
  }

  const errorMessage = (cause: unknown) => {
    const reason = modelDiscoveryReason(cause)

    return reason === "failed"
      ? language.t("settings.providers.custom.models.fetch.failed")
      : reason
        ? language.t(`settings.modelVerification.${reason}`)
        : cause === "timeout"
          ? language.t("common.requestFailed")
          : formatServerError(cause, language.t)
  }

  const fetchModels = () => {
    const providerID = props.providerID

    if (!providerID) return
    setForm({ suggestions: [], selected: [] })
    setForm("verification", reconcile({}))
    start({ type: "discover", providerID })
  }

  const applyModels = () => {
    const providerID = props.providerID

    if (!providerID) return
    start({
      type: "models.resolve",
      providerID,
      models: Object.fromEntries(
        form.suggestions
          .filter((item) => form.selected.includes(item.id) && !added(item.id))
          .map((item) => [item.id, { visible: true, personal: library()[item.id], discovered: item }]),
      ),
    })
  }

  const openModels = () => {
    if (form.fetchOpen || !props.providerID) return
    setForm("fetchOpen", true)
    void dialog.push(
      () => (
        <ModelFetchDialog
          open={form.fetchOpen}
          loading={busy()}
          error={error() ? errorMessage(error()) : undefined}
          models={form.suggestions}
          selected={form.selected}
          added={added}
          verification={form.verification}
          disabled={busy() || !form.selected.some((id) => !added(id))}
          toggle={(id) =>
            setForm("selected", (ids) => (ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]))
          }
          apply={applyModels}
          retry={!busy() && (!!error() || !form.suggestions.length) ? fetchModels : undefined}
        />
      ),
      () => {
        if (!form.fetchOpen) return
        const current = untrack(machine)

        if (current.status === "idle") dispatch({ type: "connection.changed" })

        if (
          current.status === "running" &&
          (current.operation.type === "discover" || current.operation.type === "models.resolve")
        ) {
          dispatch({ type: "connection.changed" })
          controllers.get(current.attempt)?.abort()
        }

        setForm({ fetchOpen: false, suggestions: [], selected: [] })
        setForm("verification", reconcile({}))
      },
    )
    fetchModels()
  }

  return (
    <section class="model-library" data-focus-scope>
      <div class="settings-section-header">
        <h3 class="settings-section-title">
          {language.t(props.providerID ? "settings.providers.custom.models.label" : "settings.modelLibrary.title")}
        </h3>
        <div class="model-library-actions">
          <Show when={props.providerID}>
            <Button variant="neutral" size="normal" disabled={busy() && !form.fetchOpen} onClick={openModels}>
              {language.t("settings.providers.custom.models.fetch")}
            </Button>
          </Show>
          <Button variant="neutral" size="normal" icon="plus" disabled={busy()} onClick={() => open()}>
            {language.t("settings.providers.custom.models.add")}
          </Button>
        </div>
      </div>
      <Show when={busy() && !form.fetchOpen}>
        <div role="status">
          <Loader class="size-4" /> {language.t("common.loading")}
        </div>
      </Show>
      <Show when={!form.fetchOpen && error()}>
        {(cause) => (
          <div role="alert" class="settings-custom-provider-error">
            {errorMessage(cause())}
          </div>
        )}
      </Show>
      <Show when={form.editing}>
        <div class="model-library-panel">
          <div class="model-library-grid">
            <label>
              {language.t("settings.providers.custom.models.id.placeholder")}
              <TextInput
                class="!w-full"
                placeholder={language.t("settings.providers.custom.models.id.placeholder")}
                value={form.value.id}
                disabled={busy() || form.existing}
                onInput={(event) => {
                  setBuiltin(undefined)
                  setForm("verification", reconcile({}))
                  setForm("value", "id", event.currentTarget.value)
                  suggest()
                }}
              />
            </label>
            <label>
              {language.t("settings.providers.custom.models.name.placeholder")}
              <TextInput
                class="!w-full"
                value={form.value.name}
                placeholder={fallback().name ?? ""}
                disabled={busy()}
                onInput={(event) => setForm("value", "name", event.currentTarget.value)}
              />
            </label>
          </div>
          <ModelContextSlider
            value={form.value.context}
            fallback={
              props.providerID
                ? (fallback().context ??
                  (scoped()
                    ? undefined
                    : props.catalog?.find((item) => item.id === form.value.id.trim())?.limit?.context))
                : undefined
            }
            label={language.t("settings.providers.custom.models.context.aria", {
              model: form.value.id.trim() || form.value.name.trim(),
            })}
            disabled={busy()}
            onInput={(value) => {
              setForm("value", "context", value)
              setForm("contextEdited", true)
            }}
          />
          <ModelVerification status={form.verification[form.value.id.trim()]} />
          <fieldset>
            <legend>{language.t("settings.providers.custom.models.thinking.label")}</legend>
            <div class="model-library-choices">
              <For each={levels}>
                {(value) => (
                  <label>
                    <input
                      type="checkbox"
                      checked={(form.levelsEdited ? form.value.levels : (fallback().levels ?? [])).includes(value)}
                      disabled={busy()}
                      onChange={() => toggle(value)}
                    />{" "}
                    {language.t(levelKeys[value])}
                  </label>
                )}
              </For>
            </div>
          </fieldset>
          <div class="model-library-actions">
            <Button
              variant="neutral"
              size="small"
              disabled={busy()}
              onClick={() => {
                clearTimeout(suggestTimer)
                setForm("editing", false)
              }}
            >
              {language.t("common.cancel")}
            </Button>
            <Button
              variant="contrast"
              size="small"
              disabled={
                busy() || !form.value.id.trim() || readonly(form.value.id.trim()) || !isValidContext(form.value.context)
              }
              onClick={save}
            >
              {language.t("common.save")}
            </Button>
          </div>
        </div>
      </Show>
      <div class="model-library-list">
        <Show
          when={props.providerID}
          fallback={
            <For each={Object.entries(library())}>
              {([id, value]) => (
                <div class="settings-provider-row">
                  <span class="settings-provider-name">
                    {value.name ?? id}
                    <small class="settings-provider-model-meta">{metadata(id, value.name ?? id, value)}</small>
                  </span>
                  <Button size="small" variant="ghost-muted" disabled={busy()} onClick={() => open(id, value)}>
                    {language.t("common.edit")}
                  </Button>
                  <Button
                    size="small"
                    variant="ghost-muted"
                    disabled={busy()}
                    onClick={() => start({ type: "library.save", id, parameters: null })}
                  >
                    {language.t("common.delete")}
                  </Button>
                </div>
              )}
            </For>
          }
        >
          <For each={rows()}>
            {(row) => (
              <div class="settings-provider-row">
                <span class="settings-provider-name">
                  {row.name}
                  <small class="settings-provider-model-meta">
                    {metadata(
                      row.id,
                      row.name,
                      modelParameters(row.entry?.parameters, configured(row.id), undefined, undefined),
                      scoped() ? undefined : props.catalog?.find((item) => item.id === row.id),
                    )}
                  </small>
                </span>
                <Show when={!readonly(row.id)}>
                  <Button
                    size="small"
                    variant="ghost-muted"
                    disabled={busy()}
                    onClick={() =>
                      open(row.id, modelParameters(row.entry?.parameters, configured(row.id), undefined, undefined))
                    }
                  >
                    {language.t("common.edit")}
                  </Button>
                  <Show when={added(row.id)}>
                    <Button
                      size="small"
                      variant="ghost-muted"
                      disabled={busy()}
                      onClick={() => {
                        const providerID = props.providerID
                        const target = { credentialID: props.credentialID }

                        if (!providerID) return
                        void dialog.push(() => (
                          <ConfirmModelDelete
                            name={row.name}
                            onConfirm={() => start({ type: "models.delete", providerID, id: row.id }, target)}
                          />
                        ))
                      }}
                    >
                      {language.t("common.delete")}
                    </Button>
                  </Show>
                  <Switch
                    checked={row.entry?.visible ?? true}
                    disabled={busy()}
                    onChange={(visible) => {
                      const providerID = props.providerID

                      if (providerID) start({ type: "models.save", providerID, models: { [row.id]: { visible } } })
                    }}
                    hideLabel
                  >
                    {row.name}
                  </Switch>
                </Show>
              </div>
            )}
          </For>
        </Show>
      </div>
    </section>
  )
}

export function ConfirmModelDelete(props: { name: string; onConfirm: () => void }) {
  const dialog = useDialog()
  const language = useLanguage()

  return (
    <Dialog fit>
      <DialogHeader hideClose>
        <DialogTitleGroup
          title={language.t("settings.modelLibrary.delete.title", { model: props.name })}
          description={language.t("settings.modelLibrary.delete.description")}
        />
      </DialogHeader>
      <DialogFooter>
        <Button variant="ghost" autofocus disabled={dialog.closing} onClick={() => dialog.close()}>
          {language.t("common.cancel")}
        </Button>
        <Button
          variant="danger"
          disabled={dialog.closing}
          onClick={() => {
            if (dialog.closing) return
            dialog.close()
            props.onConfirm()
          }}
        >
          {language.t("common.delete")}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}
