import { Predicate } from "effect"
import type { ExperimentalConfigUpdateInput } from "@opencode/client/promise"
import type { CustomProviderInfo } from "./custom"
import type { ConfigProvider } from "@opencode/schema/config/provider"
import { modelParameters } from "./model-parameters"
import type { ModelVerificationStatus } from "./model-verification"

/** What a config patch writes for one provider id. */
type ProviderEntry = NonNullable<NonNullable<ExperimentalConfigUpdateInput["providers"]>[string]>

export type CustomProviderEntry = ProviderEntry

type CustomProviderModelEntry = {
  -readonly [Key in keyof ModelConfig]: ModelConfig[Key] extends readonly (infer Item)[] ? Item[] : ModelConfig[Key]
}

/** The four request protocols a custom provider can speak. */
export type CustomProviderProtocol = "openai" | "openai-responses" | "anthropic" | "google"

/** The npm package each protocol speaks. */
export const CUSTOM_PROVIDER_PACKAGES = {
  openai: "@ai-sdk/openai-compatible",
  "openai-responses": "@ai-sdk/openai",
  anthropic: "@ai-sdk/anthropic",
  google: "@ai-sdk/google",
} as const satisfies Record<CustomProviderProtocol, string>

/**
 * Thinking strengths a model may expose, in menu order. `none` is the off switch: it writes the reasoning toggle,
 * every other value writes one entry of `capabilities.reasoning.effort`. `xhigh` and `max` are separate strengths;
 * `max` is not an alias for `xhigh`.
 */
export type CustomProviderThinkingLevel = "none" | "low" | "medium" | "high" | "xhigh" | "max"

export const CUSTOM_PROVIDER_THINKING_LEVELS = [
  "none",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
] as const satisfies readonly CustomProviderThinkingLevel[]

export type CustomProviderModelRow = {
  readonly id: string
  readonly name: string
  readonly context: string
  readonly output: string
  readonly input: readonly string[]
  readonly levels: readonly CustomProviderThinkingLevel[]
  readonly manual: ConfigProvider.ModelParameters
  readonly manualFields: readonly ("name" | "context" | "output")[]
  readonly discovered?: ConfigProvider.ModelParameters
  readonly levelsEdited: boolean
  /** True once the row was edited, so fetching models keeps it even while its ID is empty. */
  readonly edited: boolean
}

export type CustomProviderDraft = {
  readonly name: string
  readonly id: string
  /** True once the user typed the id, so a later display name no longer rewrites it. Always true while editing. */
  readonly idEdited: boolean
  readonly protocol: CustomProviderProtocol
  readonly package: string
  readonly baseURL: string
  readonly models: readonly CustomProviderModelRow[]
  readonly apiKey: string
}

export type CustomProviderFormErrorKey =
  | "settings.providers.custom.error.nameRequired"
  | "settings.providers.custom.error.idRequired"
  | "settings.providers.custom.error.idInvalid"
  | "settings.providers.custom.error.packageRequired"
  | "settings.providers.custom.error.urlInvalid"
  | "settings.providers.custom.error.keyRequired"
  | "settings.providers.custom.error.modelRequired"
  | "settings.providers.custom.error.modelDuplicate"
  | "settings.providerModels.urlRequired"

export type CustomProviderFormErrors = {
  readonly name?: CustomProviderFormErrorKey
  readonly id?: CustomProviderFormErrorKey
  readonly package?: CustomProviderFormErrorKey
  readonly baseURL?: CustomProviderFormErrorKey
  readonly models?: CustomProviderFormErrorKey
  readonly apiKey?: CustomProviderFormErrorKey
}

export type CustomProviderFormIssue =
  | { readonly kind: "validation"; readonly errors: CustomProviderFormErrors }
  | { readonly kind: "request"; readonly error: unknown }

/** The open "fetch models" list, with the IDs the user ticked. */
type CustomProviderFetch =
  | { readonly status: "loading"; readonly attempt: number }
  | { readonly status: "failed"; readonly error: unknown }
  | {
      readonly status: "ready"
      readonly models: readonly ConfigProvider.ModelSuggestion[]
      readonly selected: readonly string[]
      readonly added: readonly string[]
    }

type Base = {
  readonly mode: "add" | "edit"
  readonly preset: boolean
  readonly verification: Readonly<Record<string, ModelVerificationStatus>>
  readonly storedKey?: string
  readonly discoveredExisting?: boolean
  readonly attempt: number
  readonly draft: CustomProviderDraft
  /** The saved entry an edit started from; a save keeps every field the form does not ask about. */
  readonly original?: CustomProviderInfo
  readonly library: Readonly<Record<string, ConfigProvider.ModelParameters>>
  readonly suggestions: Readonly<Record<string, ConfigProvider.ModelParameters>>
}

/**
 * The custom provider form.
 * - `editing`: the fields are editable, with the issue of the last submit if it failed. `fetch` is the open model list.
 * - `saving`: the config patch, and the API key when one was typed, are on their way.
 * - `saved`: the provider is in the configuration; the dialog closes.
 * - `disposed`: the dialog is gone; a result that still arrives only refreshes the catalogs.
 */
export type CustomProviderFormState =
  | (Base & {
      readonly status: "editing"
      readonly issue?: CustomProviderFormIssue
      readonly fetch?: CustomProviderFetch
    })
  | (Base & { readonly status: "saving" })
  | (Base & { readonly status: "saved" })
  | (Base & { readonly status: "disposed" })

export type CustomProviderFormEvent =
  | {
      readonly type: "field.changed"
      readonly field: "name" | "id" | "package" | "baseURL" | "apiKey"
      readonly value: string
    }
  | { readonly type: "protocol.changed"; readonly protocol: CustomProviderProtocol }
  | { readonly type: "model.added" }
  | { readonly type: "model.removed"; readonly index: number }
  | {
      readonly type: "model.changed"
      readonly index: number
      readonly field: "id" | "name" | "context" | "output"
      readonly value: string
    }
  | { readonly type: "model.level.toggled"; readonly index: number; readonly level: CustomProviderThinkingLevel }
  | { readonly type: "library.loaded"; readonly library: Readonly<Record<string, ConfigProvider.ModelParameters>> }
  | { readonly type: "model.suggested"; readonly id: string; readonly parameters: ConfigProvider.ModelParameters }
  | { readonly type: "models.fetch.opened" }
  | {
      readonly type: "models.fetch.succeeded"
      readonly attempt: number
      readonly models: readonly ConfigProvider.ModelSuggestion[]
      readonly added?: readonly string[]
    }
  | { readonly type: "models.fetch.failed"; readonly attempt: number; readonly error: unknown }
  | { readonly type: "models.fetch.toggled"; readonly id: string }
  | { readonly type: "models.fetch.applied" }
  | { readonly type: "models.fetch.cancelled" }
  | { readonly type: "submitted" }
  | {
      readonly type: "verification"
      readonly attempt: number
      readonly id: string
      readonly status: ModelVerificationStatus
    }
  | { readonly type: "verification.failed"; readonly attempt: number }
  | { readonly type: "save.partial"; readonly attempt: number }
  | { readonly type: "save.succeeded"; readonly attempt: number }
  | {
      readonly type: "save.failed"
      readonly attempt: number
      readonly stage: "config" | "key"
      readonly error: unknown
    }
  | { readonly type: "disposed" }

export type CustomProviderFormEffect =
  | { readonly type: "discover"; readonly attempt: number; readonly draft: CustomProviderDraft }
  | { readonly type: "suggest"; readonly id: string; readonly providerID: string }
  | {
      readonly type: "save"
      readonly verify: readonly string[]
      readonly connectionOnly: boolean
      readonly attempt: number
      readonly id: string
      readonly entry: CustomProviderEntry
      readonly draft: CustomProviderDraft
      readonly original?: CustomProviderInfo
      readonly library: Readonly<Record<string, ConfigProvider.ModelParameters>>
      readonly suggestions: Readonly<Record<string, ConfigProvider.ModelParameters>>
      readonly visibility: Readonly<Record<string, { readonly visible: boolean }>>
      /** Only when the user typed one; it is stored as a credential, never in the configuration. */
      readonly apiKey?: string
    }
  /** The provider is saved: the driver closes the dialog and tells the opener which id it saved. */
  | { readonly type: "saved"; readonly id: string }
  | { readonly type: "catalog.refresh" }

export type CustomProviderFormTransition = {
  readonly state: CustomProviderFormState
  readonly effects: readonly CustomProviderFormEffect[]
}

export type CustomProviderFormInput = {
  readonly mode: "add" | "edit"
  readonly presetName?: string
  readonly providerID?: string
  readonly definition?: CustomProviderInfo
}

const PROVIDER_ID = /^[a-z0-9][a-z0-9._-]*$/

export function createCustomProviderFormState(input: CustomProviderFormInput): CustomProviderFormState {
  const definition = input.definition
  const protocol = protocolOf(definition?.package)
  const baseURL = definition?.settings?.baseURL

  const models: CustomProviderModelRow[] = definition
    ? Object.entries(definition.models ?? {}).map(([id, model]) => ({
        id,
        name: model.name ?? "",
        context: model.limit?.context ? String(model.limit.context) : "",
        output: model.limit?.output ? String(model.limit.output) : "",
        input: model.capabilities?.input ?? [],
        levels: reasoningLevels(model.capabilities?.reasoning),
        manual: {
          name: model.name,
          context: model.limit?.context,
          output: model.limit?.output,
          input: model.capabilities?.input,
          levels: model.capabilities?.reasoning ? reasoningLevels(model.capabilities.reasoning) : undefined,
        },
        manualFields: [],
        levelsEdited: false,
        edited: true,
      }))
    : []

  // Every add and edit starts with a row to type in.
  if (models.length === 0) models.push(blankModelRow())

  return {
    status: "editing",
    mode: input.mode,
    preset: input.presetName !== undefined,
    verification: {},
    attempt: 0,
    original: definition,
    library: {},
    suggestions: {},
    draft: {
      name: input.presetName ?? definition?.name ?? "",
      id: input.providerID ?? "",
      idEdited: input.mode === "edit" || !!input.presetName,
      protocol,
      package: definition?.package ?? CUSTOM_PROVIDER_PACKAGES[protocol],
      baseURL: Predicate.isString(baseURL) ? baseURL : "",
      models,
      apiKey: "",
    },
  }
}

export function transitionCustomProviderForm(
  state: CustomProviderFormState,
  event: CustomProviderFormEvent,
): CustomProviderFormTransition {
  const same = { state, effects: [] }

  if (event.type === "disposed") {
    if (state.status === "disposed") return same

    return { state: { ...base(state), status: "disposed" }, effects: [] }
  }

  if (event.type === "verification" || event.type === "verification.failed") {
    if (state.status !== "saving" || state.attempt !== event.attempt) return same

    if (event.type === "verification.failed") return { state: { ...base(state), status: "editing" }, effects: [] }

    return {
      state: { ...state, verification: { ...state.verification, [event.id]: event.status } },
      effects: [],
    }
  }

  if (event.type === "save.succeeded" || event.type === "save.failed" || event.type === "save.partial") {
    // The form moved on while the server worked. A provider it did save still has to reach the catalogs.
    if (state.status !== "saving" || state.attempt !== event.attempt) {
      const saved = event.type !== "save.failed" || event.stage === "key"

      return saved ? { state, effects: [{ type: "catalog.refresh" }] } : same
    }

    if (event.type === "save.succeeded")
      return {
        state: { ...base(state), status: "saved" },
        effects: [{ type: "saved", id: state.draft.id.trim() }],
      }

    if (event.type === "save.partial")
      return {
        state: { ...base(state), status: "editing", storedKey: state.draft.apiKey.trim() || undefined },
        effects: [{ type: "catalog.refresh" }],
      }

    return {
      state: { ...base(state), status: "editing", issue: { kind: "request", error: event.error } },
      effects: event.stage === "key" ? [{ type: "catalog.refresh" }] : [],
    }
  }

  if (state.status !== "editing") return same

  if (event.type === "library.loaded") {
    const next = { ...state, library: event.library }

    return {
      state: { ...next, draft: { ...next.draft, models: next.draft.models.map((row) => fillRow(row, next)) } },
      effects: [],
    }
  }

  if (event.type === "model.suggested") {
    const next = { ...state, suggestions: { ...state.suggestions, [event.id]: event.parameters } }

    return {
      state: {
        ...next,
        draft: {
          ...next.draft,
          models: next.draft.models.map((row) => (row.id.trim() === event.id ? fillRow(row, next) : row)),
        },
      },
      effects: [],
    }
  }

  if (event.type === "submitted") return submit(state)

  if (event.type === "protocol.changed") {
    if (state.draft.protocol === event.protocol && !state.issue) return same

    return changed(state, {
      ...state.draft,
      protocol: event.protocol,
      package: CUSTOM_PROVIDER_PACKAGES[event.protocol],
    })
  }

  if (event.type === "model.added")
    return changed(state, { ...state.draft, models: [...state.draft.models, blankModelRow()] })

  if (event.type === "model.removed") {
    const models = state.draft.models.filter((_, index) => index !== event.index)

    if (models.length === state.draft.models.length && !state.issue && !state.fetch) return same

    return changed(state, { ...state.draft, models: models.length ? models : [blankModelRow()] })
  }

  if (event.type === "model.changed") {
    const row = state.draft.models[event.index]

    if (!row) return same

    if (row[event.field] === event.value && !state.issue && !state.fetch) return same

    const manual =
      event.field === "id"
        ? row.manual
        : {
            ...row.manual,
            [event.field]:
              event.field === "context" || event.field === "output" ? Number(event.value) || undefined : event.value,
          }

    const draft = {
      ...state.draft,
      models: state.draft.models.map((item, index) =>
        index === event.index
          ? fillRow(
              {
                ...item,
                [event.field]: event.value,
                manual,
                manualFields:
                  event.field === "id" ? item.manualFields : [...new Set([...item.manualFields, event.field])],
                discovered: event.field === "id" ? undefined : item.discovered,
                edited: true,
              },
              state,
            )
          : item,
      ),
    }

    const result = changed(state, draft)

    if (event.field !== "id" || !event.value.trim()) return result

    return { ...result, effects: [{ type: "suggest", id: event.value.trim(), providerID: state.draft.id.trim() }] }
  }

  if (event.type === "model.level.toggled") {
    const row = state.draft.models[event.index]

    if (!row) return same

    const levels = row.levels.includes(event.level)
      ? row.levels.filter((level) => level !== event.level)
      : CUSTOM_PROVIDER_THINKING_LEVELS.filter((level) => level === event.level || row.levels.includes(level))

    return changed(state, {
      ...state.draft,
      models: state.draft.models.map((item, index) =>
        index === event.index
          ? { ...item, levels, manual: { ...item.manual, levels }, levelsEdited: true, edited: true }
          : item,
      ),
    })
  }

  if (event.type === "models.fetch.opened") {
    if (state.fetch) return same
    const attempt = state.attempt + 1

    return {
      state: {
        ...base(state),
        status: "editing",
        attempt,
        discoveredExisting: false,
        draft: state.draft,
        issue: state.issue,
        fetch: { status: "loading", attempt },
      },
      effects: [{ type: "discover", attempt, draft: state.draft }],
    }
  }

  if (event.type === "models.fetch.succeeded" || event.type === "models.fetch.failed") {
    if (state.fetch?.status !== "loading" || state.fetch.attempt !== event.attempt) return same

    return {
      state: {
        ...state,
        discoveredExisting:
          event.type === "models.fetch.succeeded" &&
          !!state.draft.apiKey.trim() &&
          event.models.some((model) => event.added?.includes(model.id)),
        fetch:
          event.type === "models.fetch.succeeded"
            ? {
                status: "ready",
                models: event.models,
                selected: [],
                added: [...new Set([...(event.added ?? []), ...state.draft.models.map((row) => row.id.trim())])],
              }
            : { status: "failed", error: event.error },
      },
      effects: [],
    }
  }

  if (event.type === "models.fetch.toggled") {
    const fetch = state.fetch

    if (
      fetch?.status !== "ready" ||
      fetch.added.includes(event.id) ||
      !fetch.models.some((model) => model.id === event.id)
    )
      return same

    const selected = fetch.selected.includes(event.id)
      ? fetch.selected.filter((id) => id !== event.id)
      : [...fetch.selected, event.id]

    return {
      state: {
        ...base(state),
        status: "editing",
        draft: state.draft,
        issue: state.issue,
        fetch: { ...fetch, selected },
      },
      effects: [],
    }
  }

  if (event.type === "models.fetch.cancelled") {
    if (!state.fetch) return same

    return { state: { ...base(state), status: "editing", draft: state.draft, issue: state.issue }, effects: [] }
  }

  if (event.type === "models.fetch.applied") {
    if (state.fetch?.status !== "ready") return same

    const selected = new Set(state.fetch.selected)
    const present = new Set(state.draft.models.flatMap((row) => (row.id.trim() ? [row.id.trim()] : [])))

    const fetched = state.fetch.models.flatMap((model) =>
      selected.has(model.id) && !present.has(model.id)
        ? [fillRow({ ...blankModelRow(), id: model.id, discovered: model }, state)]
        : [],
    )

    // Only rows the user touched survive: an empty, untouched default row makes way for the fetched ones.
    const kept = state.draft.models.filter((row) => row.edited || row.id.trim() || row.name.trim())
    const models = [...kept, ...fetched]

    const result = changed(state, { ...state.draft, models: models.length ? models : [blankModelRow()] })

    return {
      ...result,
      effects: fetched.map((row) => ({ type: "suggest" as const, id: row.id, providerID: state.draft.id.trim() })),
    }
  }

  if (event.field === "id") {
    // An edit keeps the id it started from: a patch replaces the entry of one id and cannot rename it.
    if (state.mode === "edit") return same

    if (state.draft.id === event.value && state.draft.idEdited && !state.issue && !state.fetch) return same

    return changed(state, { ...state.draft, id: event.value, idEdited: true })
  }

  if (event.field === "name") {
    const draft = {
      ...state.draft,
      name: event.value,
      id: state.draft.idEdited ? state.draft.id : slugify(event.value),
    }

    if (draft.name === state.draft.name && draft.id === state.draft.id && !state.issue && !state.fetch) return same

    return changed(state, draft)
  }

  if (state.draft[event.field] === event.value && !state.issue && !state.fetch) return same

  return changed(state, { ...state.draft, [event.field]: event.value })
}

/** What the form shows; every field the dialog reads comes from here. */
export function customProviderFormView(state: CustomProviderFormState) {
  const issue = state.status === "editing" ? state.issue : undefined
  const fetch = state.status === "editing" ? state.fetch : undefined

  return {
    draft: state.draft,
    verification: state.verification,
    stored: !!state.storedKey && state.storedKey === state.draft.apiKey.trim(),
    busy: state.status === "saving",
    disabled: state.status !== "editing",
    errors: issue?.kind === "validation" ? issue.errors : {},
    requestError: issue?.kind === "request" ? issue.error : undefined,
    fetch,
    rowErrors: issue?.kind === "validation" ? customProviderModelRowErrors(state.draft.models) : [],
  }
}

/** The server can reuse a saved key only at the provider's saved address. */
export function customProviderFetchReady(draft: CustomProviderDraft, savedURL?: string) {
  const url = draft.baseURL.trim()

  return (draft.apiKey.trim() !== "" || url === savedURL) && isRequestURL(url)
}

/**
 * The problem each model row shows under it, by row index. A repeated ID is reported on the row that repeats it,
 * and an empty ID on every row still missing one.
 */
export function customProviderModelRowErrors(
  models: readonly CustomProviderModelRow[],
): readonly (CustomProviderFormErrorKey | undefined)[] {
  const seen = new Set<string>()

  return models.map((row) => {
    const id = row.id.trim()

    if (!id) return "settings.providers.custom.error.modelRequired"

    if (seen.has(id)) return "settings.providers.custom.error.modelDuplicate"

    seen.add(id)

    return undefined
  })
}

/** Every problem with the draft, keyed by the field that shows it. */
export function customProviderFormErrors(draft: CustomProviderDraft): CustomProviderFormErrors {
  const errors: { -readonly [Field in keyof CustomProviderFormErrors]?: CustomProviderFormErrorKey } = {}
  const id = draft.id.trim()
  const baseURL = draft.baseURL.trim()
  const rowErrors = customProviderModelRowErrors(draft.models)

  if (!draft.name.trim()) errors.name = "settings.providers.custom.error.nameRequired"

  if (!id) errors.id = "settings.providers.custom.error.idRequired"

  if (id && !PROVIDER_ID.test(id)) errors.id = "settings.providers.custom.error.idInvalid"

  if (!draft.package.trim()) errors.package = "settings.providers.custom.error.packageRequired"

  if (baseURL && !isRequestURL(baseURL)) errors.baseURL = "settings.providers.custom.error.urlInvalid"

  if (draft.models.some((row) => !row.id.trim())) errors.models = "settings.providers.custom.error.modelRequired"
  else if (rowErrors.includes("settings.providers.custom.error.modelDuplicate"))
    errors.models = "settings.providers.custom.error.modelDuplicate"

  return errors
}

/**
 * The entry a save writes for the draft's id. A patch replaces an id whole, so every field the form does not ask
 * about stays as the saved entry had it.
 */
export function customProviderEntry(draft: CustomProviderDraft, original?: CustomProviderInfo): CustomProviderEntry {
  const baseURL = draft.baseURL.trim()

  const settings = Object.fromEntries(
    Object.entries(original?.settings ?? {})
      .filter(([key]) => key !== "baseURL")
      .concat(baseURL ? [["baseURL", baseURL]] : []),
  )

  const models = Object.fromEntries(
    draft.models.map((row) => {
      const id = row.id.trim()
      const name = row.name.trim()
      const saved = original?.models?.[id]
      const entry: CustomProviderModelEntry = { ...saved }

      if (name) entry.name = name

      const context = Number(row.context)

      if (Number.isInteger(context) && context > 0) entry.limit = { ...saved?.limit, context }
      const output = Number(row.output)

      if (Number.isInteger(output) && output > 0) entry.limit = { ...entry.limit, output }

      const reasoning = reasoningConfig(row.levels)
      const savedReasoning = saved?.capabilities?.reasoning
      const capabilities = { ...saved?.capabilities }

      if (row.manual.input !== undefined || row.input.length) capabilities.input = [...row.input]

      if ((!savedReasoning || row.levelsEdited) && (row.manual.levels !== undefined || row.levels.length))
        capabilities.reasoning =
          reasoning.supported && savedReasoning?.supported ? { ...savedReasoning, ...reasoning } : reasoning
      entry.capabilities = capabilities

      return [id, entry] as const
    }),
  )

  return {
    ...original,
    name: draft.name.trim(),
    package: draft.package.trim(),
    settings: Object.keys(settings).length ? settings : undefined,
    models: draft.models.length ? models : undefined,
  }
}

function submit(state: Extract<CustomProviderFormState, { status: "editing" }>): CustomProviderFormTransition {
  const connectionOnly =
    state.mode === "add" &&
    state.preset &&
    !!state.draft.apiKey.trim() &&
    !!state.discoveredExisting &&
    state.draft.models.every(
      (row) => !row.id.trim() && !row.name.trim() && !row.context.trim() && !row.output.trim() && !row.levels.length,
    )

  const errors: { -readonly [Field in keyof CustomProviderFormErrors]?: CustomProviderFormErrorKey } =
    customProviderFormErrors(state.draft)

  if (connectionOnly) delete errors.models

  if (!state.preset && !state.draft.baseURL.trim()) errors.baseURL = "settings.providerModels.urlRequired"

  if (state.mode === "add" && !state.draft.apiKey.trim()) errors.apiKey = "settings.providers.custom.error.keyRequired"

  if (Object.keys(errors).length > 0)
    return { state: { ...base(state), status: "editing", issue: { kind: "validation", errors } }, effects: [] }

  const attempt = state.attempt + 1
  const apiKey = state.draft.apiKey.trim()

  const unchanged =
    !apiKey &&
    state.original?.settings?.baseURL === state.draft.baseURL.trim() &&
    protocolOf(state.original.package) === state.draft.protocol

  const verify = (connectionOnly ? [] : state.draft.models)
    .map((row) => row.id.trim())
    .filter((id) => {
      if (unchanged && state.original?.models?.[id]) return false

      return !apiKey || state.verification[id] !== "ok"
    })

  return {
    state: { ...base(state), status: "saving", attempt },
    effects: [
      {
        type: "save",
        verify,
        connectionOnly,
        attempt,
        id: state.draft.id.trim(),
        entry: customProviderEntry(state.draft, state.original),
        draft: state.draft,
        original: state.original,
        library: state.library,
        suggestions: state.suggestions,
        visibility: Object.fromEntries([
          ...Object.keys(state.original?.models ?? {})
            .filter((id) => !state.draft.models.some((row) => row.id.trim() === id))
            .map((id) => [id, { visible: false }] as const),
          ...state.draft.models
            .map((row) => row.id.trim())
            .filter((id) => id && !state.original?.models?.[id])
            .map((id) => [id, { visible: true }] as const),
        ]),
        apiKey: apiKey && apiKey !== state.storedKey ? apiKey : undefined,
      },
    ],
  }
}

function changed(
  state: Extract<CustomProviderFormState, { status: "editing" }>,
  draft: CustomProviderDraft,
): CustomProviderFormTransition {
  const reset =
    draft.id !== state.draft.id ||
    draft.protocol !== state.draft.protocol ||
    draft.apiKey.trim() !== state.draft.apiKey.trim() ||
    draft.baseURL.trim() !== state.draft.baseURL.trim()

  return {
    state: {
      ...base(state),
      status: "editing",
      draft,
      verification: reset ? {} : state.verification,
      discoveredExisting: reset ? false : state.discoveredExisting,
      storedKey: draft.id === state.draft.id ? state.storedKey : undefined,
    },
    effects: [],
  }
}

function base(state: Base): Base {
  return {
    mode: state.mode,
    preset: state.preset,
    verification: state.verification,
    storedKey: state.storedKey,
    discoveredExisting: state.discoveredExisting,
    attempt: state.attempt,
    draft: state.draft,
    original: state.original,
    library: state.library,
    suggestions: state.suggestions,
  }
}

function blankModelRow(): CustomProviderModelRow {
  return {
    id: "",
    name: "",
    context: "",
    output: "",
    input: [],
    levels: [],
    manual: {},
    manualFields: [],
    levelsEdited: false,
    edited: false,
  }
}

function fillRow(row: CustomProviderModelRow, state: Pick<Base, "library" | "suggestions">): CustomProviderModelRow {
  const values = modelParameters(
    row.manual,
    state.library[row.id.trim()],
    row.discovered,
    state.suggestions[row.id.trim()],
  )

  return {
    ...row,
    name: values.name ?? "",
    context: row.manualFields.includes("context")
      ? row.context
      : values.context === undefined
        ? ""
        : String(values.context),
    output: row.manualFields.includes("output") ? row.output : values.output === undefined ? "" : String(values.output),
    input: values.input ?? [],
    levels: CUSTOM_PROVIDER_THINKING_LEVELS.filter((level) => values.levels?.includes(level)),
  }
}

export function customProviderPreparedEntry(
  effect: Extract<CustomProviderFormEffect, { type: "save" }>,
  library: Readonly<Record<string, ConfigProvider.ModelParameters>>,
  suggestions: Readonly<Record<string, ConfigProvider.ModelParameters>>,
) {
  const state = { ...effect, library, suggestions }

  return customProviderEntry(
    { ...effect.draft, models: effect.draft.models.map((row) => fillRow(row, state)) },
    effect.original,
  )
}

function protocolOf(pkg: string | undefined): CustomProviderProtocol {
  // Config may name the npm package, its native entrypoint, or either behind the `aisdk:` prefix.
  const name = (pkg ?? "").replace(/^aisdk:/, "")
  const protocol = PROTOCOL_PACKAGES.find((entry) => entry.packages.some((candidate) => name === candidate))

  // A package the form does not preset stays as saved until the user picks a protocol.
  return protocol?.protocol ?? "openai"
}

const PROTOCOL_PACKAGES: readonly {
  readonly protocol: CustomProviderProtocol
  readonly packages: readonly string[]
}[] = [
  {
    protocol: "openai-responses",
    packages: [
      CUSTOM_PROVIDER_PACKAGES["openai-responses"],
      "@opencode/ai/providers/openai",
      "@opencode/ai/providers/openai/responses",
      "@opencode/ai/providers/openai-compatible/responses",
      "@opencode/ai/providers/openai-compatible-responses",
    ],
  },
  {
    protocol: "anthropic",
    packages: [
      CUSTOM_PROVIDER_PACKAGES.anthropic,
      "@opencode/ai/providers/anthropic",
      "@opencode/ai/providers/anthropic/messages",
    ],
  },
  {
    protocol: "google",
    packages: [CUSTOM_PROVIDER_PACKAGES.google, "@opencode/ai/providers/google"],
  },
  {
    protocol: "openai",
    packages: [
      CUSTOM_PROVIDER_PACKAGES.openai,
      "@opencode/ai/providers/openai-compatible",
      "@opencode/ai/providers/openai-compatible/chat",
    ],
  },
]

type ModelConfig = NonNullable<CustomProviderInfo["models"]>[string]

type ModelReasoning = NonNullable<ModelConfig["capabilities"]>["reasoning"]

function reasoningLevels(reasoning: ModelReasoning): readonly CustomProviderThinkingLevel[] {
  if (!reasoning || !reasoning.supported) return []
  const selected = new Set<string>([...(reasoning.toggle ? ["none"] : []), ...(reasoning.effort ?? [])])

  return CUSTOM_PROVIDER_THINKING_LEVELS.filter((level) => selected.has(level))
}

/** The reasoning control a model's chosen strengths describe: an off switch when `none` is chosen, and one effort per strength. */
type ReasoningEffortConfig = {
  supported: true
  toggle?: boolean
  effort?: string[]
}

function reasoningConfig(levels: readonly CustomProviderThinkingLevel[]) {
  const effort = levels.filter((level) => level !== "none")

  if (levels.length === 0) return { supported: false } as const

  const config: ReasoningEffortConfig = { supported: true }

  if (levels.includes("none")) config.toggle = true

  if (effort.length) config.effort = [...effort]

  return config
}

function slugify(value: string) {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")

  if (slug || !value.trim()) return slug

  // The name alone identifies the provider, including when it is entirely in Chinese.
  return `provider-${Array.from(value.trim(), (char) => char.codePointAt(0)?.toString(16)).join("-")}`
}

function isRequestURL(value: string) {
  if (!URL.canParse(value)) return false
  const protocol = new URL(value).protocol

  return protocol === "http:" || protocol === "https:"
}
