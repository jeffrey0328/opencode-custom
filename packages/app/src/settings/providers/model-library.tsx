import { Button } from "@opencode/ui/button"
import { Loader } from "@opencode/ui/loader"
import { Switch } from "@opencode/ui/switch"
import { TextInput } from "@opencode/ui/text-input"
import type { ConfigEntry } from "@opencode/client/promise"
import type { ConfigProvider } from "@opencode/schema/config/provider"
import { createMemo, createSignal, For, onCleanup, Show, untrack } from "solid-js"
import { createStore } from "solid-js/store"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { formatServerError } from "@/runtime/server/errors"
import { thinkingLevelLabelKey } from "@/providers/models/thinking-menu"
import type { useModels } from "@/providers/models/models"
import { modelList, modelParameters, parameterLibrary } from "./model-parameters"
import { customProviderDefinition } from "./custom"
import { transitionLibrary, type LibraryEvent, type LibraryOperation, type LibraryState } from "./model-library-machine"

type Parameters = ConfigProvider.ModelParameters

type Suggestion = ConfigProvider.ModelSuggestion

type Draft = { id: string; name: string; context: string; output: string; input: string[]; levels: string[] }

const inputs = ["text", "image", "audio", "video", "pdf"] as const

const levels = ["none", "low", "medium", "high", "xhigh", "max"] as const

const inputKeys = {
  text: "model.details.input.text",
  image: "model.details.input.image",
  audio: "model.details.input.audio",
  video: "model.details.input.video",
  pdf: "model.details.input.pdf",
} as const

const levelKeys = {
  none: "model.thinking.level.none",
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
  entries: readonly ConfigEntry[]
  catalog?: ReturnType<ReturnType<typeof useModels>["listed"]>
  refresh: () => void
}) {
  const language = useLanguage()
  const sdk = useServerSDK()
  const library = createMemo(() => parameterLibrary(props.entries))
  const list = createMemo(() => (props.providerID ? (modelList(props.entries)[props.providerID] ?? {}) : {}))
  const [machine, setMachine] = createSignal<LibraryState>({ status: "idle", next: 1 })

  const [form, setForm] = createStore<{
    editing: boolean
    existing: boolean
    value: Draft
    inputEdited: boolean
    levelsEdited: boolean
    suggestions: Suggestion[]
    selected: string[]
    fetchOpen: boolean
  }>({
    editing: false,
    existing: false,
    value: draft(),
    inputEdited: false,
    levelsEdited: false,
    suggestions: [],
    selected: [],
    fetchOpen: false,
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

  const start = (operation: LibraryOperation) => {
    const state = dispatch({ type: "start", operation })

    if (state.status !== "running" || state.operation !== operation) return
    const attempt = state.attempt
    runs.set(
      attempt,
      setTimeout(() => dispatch({ type: "timeout", attempt }), 30000),
    )

    const task = async () => {
      if (operation.type === "discover") {
        const result = await sdk.api.experimental.model.discover({
          providerID: operation.providerID,
          location: location(),
        })

        return { type: "discover" as const, data: result.data }
      }

      if (operation.type === "suggest") {
        const result = await sdk.api.experimental.model.suggest(
          { providerID: operation.providerID, id: operation.id, location: location() },
          { signal: AbortSignal.timeout(15_000) },
        )

        return { type: "suggest" as const, data: result.data }
      }

      if (operation.type === "models.save") {
        await sdk.api.experimental.config.update({
          experimental: { model_list: { [operation.providerID]: operation.models } },
        })

        return
      }

      if (operation.type === "models.resolve") {
        const models = await Promise.all(
          Object.entries(operation.models).map(async ([id, item]) => {
            const result = await sdk.api.experimental.model
              .suggest(
                { providerID: operation.providerID, id, location: location() },
                { signal: AbortSignal.timeout(15_000) },
              )
              .then(
                (response) => response.data,
                () => undefined,
              )

            return [
              id,
              {
                visible: item.visible,
                parameters: modelParameters(item.manual, item.personal, item.discovered, result),
              },
            ] as const
          }),
        )

        const active = untrack(machine)

        if (active.status !== "running" || active.attempt !== attempt) return
        await sdk.api.experimental.config.update({
          experimental: { model_list: { [operation.providerID]: Object.fromEntries(models) } },
        })

        return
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
            operation.type === "models.resolve" ||
            operation.type === "library.save"
          )
            props.refresh()

          if (active.status !== "running" || active.attempt !== attempt) return

          if (result?.type === "discover") setForm({ suggestions: result.data, selected: [], fetchOpen: true })

          if (result?.type === "suggest" && operation.type === "suggest" && form.value.id.trim() === operation.id)
            setBuiltin(result.data)

          if (
            operation.type === "models.save" ||
            operation.type === "models.resolve" ||
            operation.type === "library.save"
          )
            setForm({ editing: false, fetchOpen: false })
          dispatch({ type: "success", attempt })
        },
        (cause) => dispatch({ type: "failure", attempt, error: cause }),
      )
      .finally(() => {
        clearTimeout(runs.get(attempt))
        runs.delete(attempt)
      })
  }

  onCleanup(() => {
    dispatch({ type: "dispose" })
    runs.forEach(clearTimeout)
    clearTimeout(suggestTimer)
  })

  const rows = createMemo(() => {
    const known = new Map((props.catalog ?? []).map((item) => [item.id, item.name]))
    Object.entries(list()).forEach(([id, item]) => known.set(id, item.parameters?.name ?? known.get(id) ?? id))

    return [...known].map(([id, name]) => ({ id, name, entry: list()[id] }))
  })

  const metadata = (id: string, name: string, value: Parameters, item?: NonNullable<typeof props.catalog>[number]) => {
    const context = value.context ?? item?.limit?.context
    const strengths = value.levels ?? Object.keys(item?.variants ?? {}).filter((level) => level !== "thinking")

    const thinking = strengths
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
    const model = customProviderDefinition(props.entries, props.providerID)?.models?.[id]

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
      fetchOpen: false,
    })

    if (id && props.providerID) start({ type: "suggest", providerID: props.providerID, id })
  }

  const save = () => {
    clearTimeout(suggestTimer)
    const id = form.value.id.trim()

    if (
      !id ||
      (form.value.context && (!Number.isSafeInteger(Number(form.value.context)) || Number(form.value.context) <= 0)) ||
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
          manual: modelParameters(manual, list()[id]?.parameters, configured(id), undefined),
          personal: library()[id],
        },
      },
    })
  }

  const toggle = (field: "input" | "levels", value: string) => {
    const current = (field === "input" ? form.inputEdited : form.levelsEdited)
      ? form.value[field]
      : (fallback()[field] ?? [])

    setForm("value", field, current.includes(value) ? current.filter((item) => item !== value) : [...current, value])
    setForm(field === "input" ? "inputEdited" : "levelsEdited", true)
  }

  return (
    <section class="model-library" data-focus-scope>
      <div class="settings-section-header">
        <h3 class="settings-section-title">
          {language.t(props.providerID ? "settings.providers.custom.models.label" : "settings.modelLibrary.title")}
        </h3>
        <div class="model-library-actions">
          <Show when={props.providerID}>
            <Button
              variant="neutral"
              size="normal"
              disabled={busy()}
              onClick={() => {
                const providerID = props.providerID

                if (providerID) start({ type: "discover", providerID })
              }}
            >
              {language.t("settings.providers.custom.models.fetch")}
            </Button>
          </Show>
          <Button variant="neutral" size="normal" icon="plus" disabled={busy()} onClick={() => open()}>
            {language.t("settings.providers.custom.models.add")}
          </Button>
        </div>
      </div>
      <Show when={busy()}>
        <div role="status">
          <Loader class="size-4" /> {language.t("common.loading")}
        </div>
      </Show>
      <Show when={error()}>
        {(cause) => (
          <div role="alert" class="settings-custom-provider-error">
            {cause() === "timeout" ? language.t("common.requestFailed") : formatServerError(cause(), language.t)}
          </div>
        )}
      </Show>
      <Show when={form.fetchOpen}>
        <div class="model-library-panel">
          <h4>{language.t("settings.providers.custom.models.fetch.title")}</h4>
          <Show when={form.suggestions.length} fallback={<p>{language.t("dialog.model.empty")}</p>}>
            <div class="model-library-results" data-scrollable>
              <For each={form.suggestions}>
                {(item) => (
                  <label class="model-library-choice">
                    <input
                      type="checkbox"
                      checked={form.selected.includes(item.id)}
                      disabled={busy()}
                      onChange={() =>
                        setForm("selected", (ids) =>
                          ids.includes(item.id) ? ids.filter((id) => id !== item.id) : [...ids, item.id],
                        )
                      }
                    />{" "}
                    <span>
                      {item.name ?? item.id}{" "}
                      <Show when={item.name && item.name !== item.id}>
                        <small>{item.id}</small>
                      </Show>
                    </span>
                  </label>
                )}
              </For>
            </div>
          </Show>
          <div class="model-library-actions">
            <Button variant="neutral" size="small" onClick={() => setForm("fetchOpen", false)}>
              {language.t("common.cancel")}
            </Button>
            <Button
              variant="contrast"
              size="small"
              disabled={busy() || !form.selected.length}
              onClick={() => {
                const providerID = props.providerID

                if (!providerID) return
                start({
                  type: "models.resolve",
                  providerID,
                  models: Object.fromEntries(
                    form.suggestions
                      .filter((item) => form.selected.includes(item.id))
                      .map((item) => [
                        item.id,
                        {
                          visible: true,
                          manual: modelParameters(
                            list()[item.id]?.parameters,
                            configured(item.id),
                            undefined,
                            undefined,
                          ),
                          personal: library()[item.id],
                          discovered: item,
                        },
                      ]),
                  ),
                })
              }}
            >
              {language.t("settings.providers.custom.models.fetch.apply")}
            </Button>
          </div>
        </div>
      </Show>
      <Show when={form.editing}>
        <div class="model-library-panel">
          <label>
            {language.t("settings.providers.custom.models.id.placeholder")}
            <TextInput
              class="!w-full"
              placeholder={language.t("settings.providers.custom.models.id.placeholder")}
              value={form.value.id}
              disabled={busy() || form.existing}
              onInput={(event) => {
                setBuiltin(undefined)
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
          <div class="model-library-grid">
            <label>
              {language.t("settings.providers.custom.models.context.label")}
              <TextInput
                class="!w-full"
                type="number"
                min="1"
                value={form.value.context}
                placeholder={String(fallback().context ?? "")}
                disabled={busy()}
                onInput={(event) => setForm("value", "context", event.currentTarget.value)}
              />
            </label>
            <label>
              {language.t("model.details.output")}
              <TextInput
                class="!w-full"
                type="number"
                min="1"
                value={form.value.output}
                placeholder={String(fallback().output ?? "")}
                disabled={busy()}
                onInput={(event) => setForm("value", "output", event.currentTarget.value)}
              />
            </label>
          </div>
          <fieldset>
            <legend>{language.t("model.details.input")}</legend>
            <div class="model-library-choices">
              <For each={inputs}>
                {(value) => (
                  <label>
                    <input
                      type="checkbox"
                      checked={(form.inputEdited ? form.value.input : (fallback().input ?? [])).includes(value)}
                      disabled={busy()}
                      onChange={() => toggle("input", value)}
                    />{" "}
                    {language.t(inputKeys[value])}
                  </label>
                )}
              </For>
            </div>
          </fieldset>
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
                      onChange={() => toggle("levels", value)}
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
            <Button variant="contrast" size="small" disabled={busy() || !form.value.id.trim()} onClick={save}>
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
                      props.catalog?.find((item) => item.id === row.id),
                    )}
                  </small>
                </span>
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
              </div>
            )}
          </For>
        </Show>
      </div>
    </section>
  )
}
