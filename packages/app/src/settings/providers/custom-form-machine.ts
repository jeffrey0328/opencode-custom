import { Predicate } from "effect"
import type { ExperimentalConfigUpdateInput } from "@opencode/client/promise"
import type { CustomProviderInfo } from "./custom"
import type { ConfigProvider } from "@opencode/schema/config/provider"
import { modelParameters } from "./model-parameters"
import { isValidContext } from "./model-context-scale"

/** What a config patch writes for one provider id. */
type ProviderEntry = NonNullable<NonNullable<ExperimentalConfigUpdateInput["providers"]>[string]>

export type CustomProviderEntry = ProviderEntry

export function customProviderCredentialRejected(input: { readonly tag?: string; readonly status?: number }) {
  return input.status === 400 || input.tag === "InvalidRequestError" || !!input.tag?.endsWith("BadRequest")
}

type CustomProviderModelEntry = {
  -readonly [Key in keyof ModelConfig]: ModelConfig[Key] extends readonly (infer Item)[] ? Item[] : ModelConfig[Key]
}

/** Official Gemini API endpoint used when the user selects the official Google address. */
export const GOOGLE_OFFICIAL_BASE_URL = "https://generativelanguage.googleapis.com/v1beta"

export type GoogleEndpointMode = "official" | "custom"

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
  readonly googleProtocol?: "auto" | "generate" | "interactions"
  readonly googleBaseURL?: string
  readonly googleVersion?: boolean
  readonly googleEdited?: boolean
  readonly googleBaseEdited?: boolean
  readonly googleProtocolEdited?: boolean
  readonly googleVersionEdited?: boolean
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
  readonly visible?: boolean
}

export type CustomProviderDraft = {
  readonly name: string
  readonly id: string
  /** True once the user typed the id, so a later display name no longer rewrites it. Always true while editing. */
  readonly idEdited: boolean
  readonly protocol: CustomProviderProtocol
  readonly package: string
  readonly endpointMode: GoogleEndpointMode
  readonly baseURL: string
  readonly models: readonly CustomProviderModelRow[]
  readonly apiKey: string
  readonly envVar: string
}

export type CustomProviderFormErrorKey =
  | "settings.providers.custom.error.nameRequired"
  | "settings.providers.custom.error.idRequired"
  | "settings.providers.custom.error.idInvalid"
  | "settings.providers.custom.error.packageRequired"
  | "settings.providers.custom.error.urlInvalid"
  | "settings.providers.custom.error.keyRequired"
  | "settings.providers.custom.error.envRequired"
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
  readonly envVar?: CustomProviderFormErrorKey
}

export type CustomProviderFormIssue =
  | { readonly kind: "validation"; readonly errors: CustomProviderFormErrors }
  | { readonly kind: "request"; readonly error: unknown }

/** The open "fetch models" list, with the IDs the user ticked. */
type CustomProviderFetch =
  | { readonly status: "loading"; readonly attempt: number }
  | { readonly status: "failed"; readonly attempt: number; readonly error: unknown }
  | {
      readonly status: "ready"
      readonly models: readonly ConfigProvider.ModelSuggestion[]
      readonly selected: readonly string[]
      readonly added: readonly string[]
      readonly apiPath?: "/v1"
    }

/**
 * The replacement of a subscription connection's credential after a fresh sign-in: the sign-in runs, the saved models
 * hand over to the new credential, and a failed handover keeps the old connection and can retry.
 */
export type CustomProviderRelogin =
  | { readonly status: "signing"; readonly attempt: number }
  | { readonly status: "taking-over"; readonly attempt: number }
  | { readonly status: "failed"; readonly attempt: number; readonly credentialID?: string; readonly error: unknown }

type Base = {
  readonly mode: "add" | "edit"
  readonly preset: boolean
  readonly googleEndpointChoice: boolean
  readonly envMode: boolean
  readonly connectionOnly: boolean
  readonly connectionChecked: boolean
  readonly accountEdit: boolean
  readonly subscription: boolean
  readonly credentialID?: string
  readonly relogin?: CustomProviderRelogin
  /** The credential a completed re-login now owns the connection; requests and saves target it instead of the old one. */
  readonly replacedCredentialID?: string
  readonly modelReset?: boolean
  readonly modelsLoaded: boolean
  readonly modelsLoading: boolean
  readonly editCredentialID?: string
  readonly savedList?: Readonly<Record<string, ConfigProvider.ModelEntry>>
  readonly savedRows?: readonly CustomProviderModelRow[]
  readonly savedBaseURL: string
  readonly credentialBefore?: readonly string[]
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
      readonly field: "name" | "id" | "package" | "baseURL" | "apiKey" | "envVar"
      readonly value: string
    }
  | { readonly type: "protocol.changed"; readonly protocol: CustomProviderProtocol }
  | { readonly type: "endpoint.changed"; readonly mode: GoogleEndpointMode }
  | { readonly type: "model.added" }
  | { readonly type: "model.removed"; readonly index: number }
  | { readonly type: "model.visibility"; readonly index: number; readonly visible: boolean }
  | {
      readonly type: "model.changed"
      readonly index: number
      readonly field: "id" | "name" | "context" | "output"
      readonly value: string
    }
  | { readonly type: "model.google.changed"; readonly index: number; readonly protocol?: "auto" | "generate" | "interactions"; readonly baseURL?: string; readonly version?: boolean }
  | { readonly type: "model.level.toggled"; readonly index: number; readonly level: CustomProviderThinkingLevel }
  | { readonly type: "library.loaded"; readonly library: Readonly<Record<string, ConfigProvider.ModelParameters>> }
  | { readonly type: "edit.loading" }
  | {
      readonly type: "edit.loaded"
      readonly attempt: number
      readonly list?: Readonly<Record<string, ConfigProvider.ModelEntry>>
      readonly credentialID?: string
      readonly defaults?: Readonly<Record<string, ConfigProvider.ModelParameters>>
      readonly library?: Readonly<Record<string, ConfigProvider.ModelParameters>>
      readonly models?: CustomProviderInfo["models"]
      readonly baseURL?: string
    }
  | { readonly type: "edit.failed"; readonly attempt: number; readonly error: unknown }
  | { readonly type: "model.suggested"; readonly id: string; readonly parameters: ConfigProvider.ModelParameters }
  | { readonly type: "models.fetch.opened" }
  | {
      readonly type: "models.fetch.succeeded"
      readonly attempt: number
      readonly models: readonly ConfigProvider.ModelSuggestion[]
      readonly added?: readonly string[]
      readonly apiPath?: "/v1"
    }
  | { readonly type: "models.fetch.failed"; readonly attempt: number; readonly error: unknown }
  | { readonly type: "models.fetch.toggled"; readonly id: string }
  | { readonly type: "models.fetch.applied" }
  | { readonly type: "models.fetch.cancelled" }
  | { readonly type: "relogin.requested" }
  | { readonly type: "relogin.signed-in"; readonly attempt: number }
  | { readonly type: "relogin.takeover.succeeded"; readonly attempt: number; readonly credentialID: string }
  | {
      readonly type: "relogin.takeover.failed"
      readonly attempt: number
      readonly credentialID?: string
      readonly error: unknown
    }
  | { readonly type: "relogin.cancelled"; readonly attempt: number }
  | { readonly type: "submitted" }
  | { readonly type: "credential.created"; readonly attempt: number; readonly credentialID: string }
  | { readonly type: "credential.creating"; readonly attempt: number; readonly ids: readonly string[] }
  | { readonly type: "credential.rejected"; readonly attempt: number }
  | { readonly type: "credential.models.saved"; readonly attempt: number }
  | { readonly type: "connection.detected"; readonly existing: boolean }
  | { readonly type: "save.succeeded"; readonly attempt: number }
  | {
      readonly type: "save.failed"
      readonly attempt: number
      readonly stage: "config" | "key"
      readonly error: unknown
    }
  | { readonly type: "disposed" }

export type CustomProviderFormEffect =
  | { readonly type: "edit.load"; readonly attempt: number }
  | { readonly type: "discover"; readonly attempt: number; readonly draft: CustomProviderDraft }
  /** The fetch succeeded: the driver opens the fetched-model list. */
  | { readonly type: "models.fetch.dialog" }
  /** The fetch failed: the driver reports it outside the form, with the retry and re-login entries. */
  | { readonly type: "models.fetch.notify"; readonly attempt: number; readonly error: unknown }
  | { readonly type: "suggest"; readonly id: string; readonly providerID: string }
  /** The driver opens the provider's sign-in UI for a fresh credential. */
  | { readonly type: "relogin.open"; readonly attempt: number }
  /** The driver hands the old connection's saved models to the new credential. */
  | { readonly type: "relogin.takeover"; readonly attempt: number; readonly credentialID?: string }
  | { readonly type: "relogin.notify.failed"; readonly attempt: number; readonly error: unknown }
  | {
      readonly type: "save"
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
  readonly envMode?: boolean
  readonly defaultEnv?: string
  readonly connectionOnly?: boolean
  readonly accountEdit?: boolean
  readonly subscription?: boolean
  readonly presetName?: string
  readonly providerID?: string
  readonly definition?: CustomProviderInfo
}

const PROVIDER_ID = /^[a-z0-9][a-z0-9._-]*$/

export function createCustomProviderFormState(input: CustomProviderFormInput): CustomProviderFormState {
  const definition = input.definition
  const baseURL = definition?.settings?.baseURL
  const rawBaseURL = Predicate.isString(baseURL) ? baseURL : ""

  const preset =
    input.presetName !== undefined &&
    (!(input.connectionOnly || input.accountEdit) ||
      !definition ||
      (input.providerID === "google" && (!definition.package || protocolOf(definition.package) === "google")))

  const googleEndpointChoice = preset && !input.envMode && !input.subscription && input.providerID === "google"
  const protocol = googleEndpointChoice ? "google" : protocolOf(definition?.package)

  const endpointMode: GoogleEndpointMode =
    googleEndpointChoice && rawBaseURL.trim() !== "" && !isOfficialGoogleURL(rawBaseURL) ? "custom" : "official"

  const models: CustomProviderModelRow[] =
    definition && !input.connectionOnly
      ? Object.entries(definition.models ?? {}).map(([id, model]) => ({
          id,
          googleProtocol: ({ "@opencode/ai/providers/google": "generate", "@opencode/ai/providers/google/interactions": "interactions" } as const)[model.package ?? ""] ?? "auto",
          googleBaseURL: Predicate.isString(model.settings?.baseURL) ? model.settings.baseURL : "",
          googleVersion: model.settings?.googleApiVersion === "v1beta",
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
    preset,
    googleEndpointChoice,
    envMode: input.envMode ?? false,
    connectionOnly: input.connectionOnly ?? false,
    accountEdit: input.accountEdit ?? false,
    subscription: input.subscription ?? false,
    connectionChecked:
      !!input.envMode || !!input.connectionOnly || input.mode !== "add" || input.presetName === undefined,
    modelsLoaded: input.mode !== "edit",
    modelsLoading: false,
    savedBaseURL: rawBaseURL,
    attempt: 0,
    original: definition,
    library: {},
    suggestions: {},
    draft: {
      name: input.presetName ?? definition?.name ?? "",
      id: input.providerID ?? "",
      idEdited: input.mode === "edit" || !!input.presetName || !!input.connectionOnly,
      protocol,
      package: definition?.package ?? CUSTOM_PROVIDER_PACKAGES[protocol],
      endpointMode,
      baseURL: googleEndpointChoice && endpointMode === "official" ? "" : rawBaseURL,
      models,
      apiKey: "",
      envVar: input.defaultEnv ?? "",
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

  if (
    event.type === "credential.created" ||
    event.type === "credential.creating" ||
    event.type === "credential.rejected" ||
    event.type === "credential.models.saved"
  ) {
    if (state.status !== "saving" || state.attempt !== event.attempt) return same

    if (event.type === "credential.creating") return { state: { ...state, credentialBefore: event.ids }, effects: [] }

    if (event.type === "credential.rejected") return { state: { ...state, credentialBefore: undefined }, effects: [] }

    if (event.type === "credential.created")
      return {
        state: { ...state, credentialID: event.credentialID, storedKey: state.draft.apiKey.trim() },
        effects: [],
      }

    return { state: { ...state, modelReset: true }, effects: [] }
  }

  if (event.type === "save.succeeded" || event.type === "save.failed") {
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

    return {
      state: { ...base(state), status: "editing", issue: { kind: "request", error: event.error } },
      effects: event.stage === "key" ? [{ type: "catalog.refresh" }] : [],
    }
  }

  if (state.status !== "editing") return same

  if (event.type === "edit.loading") {
    if (state.mode !== "edit" || state.modelsLoading || state.modelsLoaded) return same

    const attempt = state.attempt + 1

    return {
      state: { ...state, modelsLoading: true, attempt, issue: undefined },
      effects: [{ type: "edit.load", attempt }],
    }
  }

  if (event.type === "edit.failed") {
    if (!state.modelsLoading || state.attempt !== event.attempt) return same

    return { state: { ...state, modelsLoading: false, issue: { kind: "request", error: event.error } }, effects: [] }
  }

  if (event.type === "edit.loaded") {
    if (!state.modelsLoading || state.attempt !== event.attempt) return same

    const original = event.models === undefined ? state.original : { ...state.original, models: event.models }

    const next = {
      ...state,
      original,
      suggestions: event.defaults ?? state.suggestions,
      library: state.accountEdit ? {} : (event.library ?? state.library),
    }

    const rows =
      event.models === undefined
        ? state.draft.models
        : createCustomProviderFormState({ mode: "edit", definition: original }).draft.models

    const existing = new Map(rows.filter((row) => row.id.trim()).map((row) => [row.id, row]))
    const ids = new Set([...existing.keys(), ...Object.keys(event.list ?? {})])

    const models = Array.from(ids, (id) => {
      const row = existing.get(id) ?? { ...blankModelRow(), id, edited: true }
      const parameters = event.list?.[id]?.parameters

      return fillRow(
        {
          ...row,
          visible: event.list?.[id]?.visible ?? true,
          manual: modelParameters(parameters, row.manual, undefined, undefined),
        },
        next,
      )
    })

    const endpointBase = state.googleEndpointChoice && event.baseURL !== undefined ? event.baseURL : undefined

    const endpointMode: GoogleEndpointMode =
      endpointBase === undefined
        ? state.draft.endpointMode
        : endpointBase.trim() === "" || isOfficialGoogleURL(endpointBase)
          ? "official"
          : "custom"

    const baseURL = endpointBase === undefined ? state.draft.baseURL : endpointMode === "official" ? "" : endpointBase

    return {
      state: {
        ...next,
        modelsLoaded: true,
        modelsLoading: false,
        editCredentialID: event.credentialID,
        savedBaseURL: endpointBase === undefined ? state.savedBaseURL : endpointBase,
        savedList: event.list,
        savedRows: models.length ? models : [blankModelRow()],
        draft: {
          ...state.draft,
          endpointMode,
          baseURL,
          models: models.length ? models : [blankModelRow()],
        },
      },
      effects: [],
    }
  }

  if (event.type === "connection.detected") {
    if (state.connectionChecked) return same

    return {
      state: {
        ...state,
        connectionChecked: true,
        connectionOnly: event.existing,
        library: event.existing ? {} : state.library,
      },
      effects: [],
    }
  }

  if (event.type === "library.loaded") {
    if (state.connectionOnly || state.accountEdit) return same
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
        savedRows: next.savedRows?.map((row) => (row.id.trim() === event.id ? fillRow(row, next) : row)),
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

  if (event.type === "endpoint.changed") {
    if (!state.googleEndpointChoice) return same

    if (state.draft.endpointMode === event.mode && !state.issue && !state.fetch) return same

    const baseURL = event.mode === "custom" && isOfficialGoogleURL(state.draft.baseURL) ? "" : state.draft.baseURL

    return changed(state, { ...state.draft, endpointMode: event.mode, baseURL })
  }

  if (event.type === "model.added")
    return changed(state, { ...state.draft, models: [...state.draft.models, blankModelRow()] })

  if (event.type === "model.visibility") {
    return changed(state, {
      ...state.draft,
      models: state.draft.models.map((row, index) =>
        index === event.index ? { ...row, visible: event.visible } : row,
      ),
    })
  }

  if (event.type === "model.removed") {
    const models = state.draft.models.filter((_, index) => index !== event.index)

    if (models.length === state.draft.models.length && !state.issue && !state.fetch) return same

    return changed(state, { ...state.draft, models: models.length ? models : [blankModelRow()] })
  }

  if (event.type === "model.google.changed") {
    if (!state.draft.models[event.index]) return same

    return changed(state, { ...state.draft, models: state.draft.models.map((row, index) => index === event.index ? { ...row, googleProtocol: event.protocol ?? row.googleProtocol, googleBaseURL: event.baseURL ?? row.googleBaseURL, googleVersion: event.version ?? row.googleVersion, googleEdited: true, googleVersionEdited: row.googleVersionEdited || event.version !== undefined, googleProtocolEdited: row.googleProtocolEdited || event.protocol !== undefined, googleBaseEdited: row.googleBaseEdited || event.baseURL !== undefined } : row) })
  }

  if (event.type === "model.changed") {
    const row = state.draft.models[event.index]

    if (!row) return same

    if (
      row[event.field] === event.value &&
      (event.field !== "context" || row.manualFields.includes("context")) &&
      !state.issue &&
      !state.fetch
    )
      return same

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
    // A failed fetch keeps its report on screen; clicking fetch again starts a new attempt over it.
    if (state.fetch && state.fetch.status !== "failed") return same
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

    if (event.type === "models.fetch.failed")
      return {
        state: { ...state, fetch: { status: "failed", attempt: event.attempt, error: event.error } },
        effects: [{ type: "models.fetch.notify", attempt: event.attempt, error: event.error }],
      }

    return {
      state: {
        ...state,
        discoveredExisting:
          !!state.draft.apiKey.trim() && event.models.some((model) => event.added?.includes(model.id)),
        fetch: {
          status: "ready",
          models: event.models,
          selected: [],
          apiPath: event.apiPath,
          // Saved provider definitions can outlive a connection; only rows in this form belong to this selection.
          added: [...new Set(state.draft.models.map((row) => row.id.trim()).filter(Boolean))],
        },
      },
      effects: [{ type: "models.fetch.dialog" }],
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

    const url = URL.canParse(state.draft.baseURL.trim()) ? new URL(state.draft.baseURL.trim()) : undefined

    const adopt =
      fetched.length > 0 &&
      state.fetch.apiPath === "/v1" &&
      state.mode === "add" &&
      !state.preset &&
      !state.envMode &&
      !state.connectionOnly &&
      !state.accountEdit &&
      !!state.draft.apiKey.trim() &&
      state.draft.protocol === "openai" &&
      url?.pathname === "/" &&
      !url.search &&
      !url.hash

    const result = changed(state, {
      ...state.draft,
      baseURL: adopt ? new URL("/v1", state.draft.baseURL.trim()).href : state.draft.baseURL,
      models: models.length ? models : [blankModelRow()],
    })

    return {
      ...result,
      effects: fetched.map((row) => ({ type: "suggest" as const, id: row.id, providerID: state.draft.id.trim() })),
    }
  }

  if (event.type === "relogin.requested") {
    if (!state.subscription) return same

    const relogin = state.relogin

    if (relogin && relogin.status !== "failed") return same

    const attempt = state.attempt + 1

    // A handover that failed still has its new credential: retry the handover instead of signing in again.
    if (relogin?.status === "failed" && relogin.credentialID)
      return {
        state: {
          ...base(state),
          status: "editing",
          attempt,
          draft: state.draft,
          issue: state.issue,
          fetch: state.fetch,
          relogin: { status: "taking-over", attempt },
        },
        effects: [{ type: "relogin.takeover", attempt, credentialID: relogin.credentialID }],
      }

    return {
      state: {
        ...base(state),
        status: "editing",
        attempt,
        draft: state.draft,
        issue: state.issue,
        fetch: state.fetch,
        relogin: { status: "signing", attempt },
      },
      effects: [{ type: "relogin.open", attempt }],
    }
  }

  if (event.type === "relogin.signed-in") {
    const relogin = state.relogin

    if (relogin?.status !== "signing" || relogin.attempt !== event.attempt) return same

    return {
      state: {
        ...base(state),
        status: "editing",
        draft: state.draft,
        issue: state.issue,
        fetch: state.fetch,
        relogin: { status: "taking-over", attempt: relogin.attempt },
      },
      effects: [{ type: "relogin.takeover", attempt: relogin.attempt }],
    }
  }

  if (event.type === "relogin.takeover.succeeded") {
    const relogin = state.relogin

    if (relogin?.status !== "taking-over" || relogin.attempt !== event.attempt) return same

    // The new credential owns the connection now: fetch its models again, and clear the old credential's verdicts.
    const attempt = state.attempt + 1

    return {
      state: {
        ...base(state),
        status: "editing",
        attempt,
        replacedCredentialID: event.credentialID,
        discoveredExisting: false,
        draft: state.draft,
        issue: state.issue,
        fetch: { status: "loading", attempt },
        relogin: undefined,
      },
      effects: [{ type: "discover", attempt, draft: state.draft }],
    }
  }

  if (event.type === "relogin.takeover.failed") {
    const relogin = state.relogin

    if (relogin?.status !== "taking-over" || relogin.attempt !== event.attempt) return same

    return {
      state: {
        ...base(state),
        status: "editing",
        draft: state.draft,
        issue: state.issue,
        fetch: state.fetch,
        relogin: {
          status: "failed",
          attempt: relogin.attempt,
          credentialID: event.credentialID,
          error: event.error,
        },
      },
      effects: [{ type: "relogin.notify.failed", attempt: relogin.attempt, error: event.error }],
    }
  }

  if (event.type === "relogin.cancelled") {
    const relogin = state.relogin

    if (relogin?.status !== "signing" || relogin.attempt !== event.attempt) return same

    // The sign-in was abandoned: the connection is untouched, and the fetch failure is reported again.
    const fetch = state.fetch

    return {
      state: {
        ...base(state),
        status: "editing",
        draft: state.draft,
        issue: state.issue,
        fetch,
        relogin: undefined,
      },
      effects:
        fetch?.status === "failed" ? [{ type: "models.fetch.notify", attempt: fetch.attempt, error: fetch.error }] : [],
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
    stored: !!state.storedKey && state.storedKey === state.draft.apiKey.trim(),
    busy: customProviderFormBusy(state),
    disabled: state.status !== "editing" || !state.modelsLoaded,
    errors: issue?.kind === "validation" ? issue.errors : {},
    requestError: issue?.kind === "request" ? issue.error : undefined,
    fetch,
    relogin: state.relogin,
    rowErrors: issue?.kind === "validation" ? customProviderModelRowErrors(state.draft.models) : [],
  }
}

/** The form is occupied while it saves, or while a re-login signs in or hands its models over. */
export function customProviderFormBusy(state: CustomProviderFormState) {
  return state.status === "saving" || state.relogin?.status === "signing" || state.relogin?.status === "taking-over"
}

export function customProviderAccountConfigChanged(state: CustomProviderFormState) {
  const urlChanged = state.googleEndpointChoice
    ? !isGoogleEndpointUnchanged(state.draft, state.savedBaseURL)
    : state.draft.baseURL.trim() !== state.savedBaseURL.trim()

  return (
    urlChanged ||
    (!!state.original?.package && state.draft.package.trim() !== state.original.package.trim()) ||
    JSON.stringify(state.draft.models) !== JSON.stringify(state.savedRows)
  )
}

export function isOfficialGoogleURL(url: string) {
  return url.trim().replace(/\/+$/, "") === GOOGLE_OFFICIAL_BASE_URL
}

export function effectiveGoogleBaseURL(draft: Pick<CustomProviderDraft, "endpointMode" | "baseURL">) {
  return draft.endpointMode === "official" ? GOOGLE_OFFICIAL_BASE_URL : draft.baseURL.trim()
}

export function isGoogleEndpointUnchanged(
  draft: Pick<CustomProviderDraft, "endpointMode" | "baseURL">,
  savedBaseURL: string,
) {
  return normalizeGoogleURL(effectiveGoogleBaseURL(draft)) === normalizeGoogleURL(savedBaseURL)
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
    draft.models
      .filter((row) => row.id.trim())
      .map((row) => {
        const id = row.id.trim()
        const name = row.name.trim()
        const saved = original?.models?.[id]
        const entry: CustomProviderModelEntry = { ...saved }

        if (name) entry.name = name

        const context = Number(row.context)

        if (Number.isInteger(context) && context > 0) entry.limit = { ...saved?.limit, context }

        if (row.manualFields.includes("context") && !row.context) {
          const limit = { ...saved?.limit }
          delete limit.context
          entry.limit = Object.keys(limit).length ? limit : undefined
        }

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
    models: Object.keys(models).length ? models : undefined,
  }
}

export function customProviderModelListPatch(
  rows: readonly CustomProviderModelRow[],
  saved: Readonly<Record<string, ConfigProvider.ModelEntry>>,
  original?: CustomProviderInfo,
) {
  const entries: Record<string, ConfigProvider.ModelEntry> = {}

  for (const [id, entry] of Object.entries(saved)) {
    if (!rows.some((row) => row.id.trim() === id)) entries[id] = { ...entry, visible: false }
  }

  for (const row of rows) {
    const id = row.id.trim()

    if (!id) continue
    const previous = saved[id]

    if (!previous && original?.models?.[id]) {
      if (row.visible === false) entries[id] = { visible: false }
      continue
    }

    if (previous && !row.manualFields.length && !row.levelsEdited) {
      entries[id] = { ...previous, visible: row.visible ?? previous.visible }
      continue
    }

    const parameters = previous
      ? { ...previous.parameters }
      : { ...modelParameters(row.manual, undefined, row.discovered, undefined) }

    const model = original?.models?.[id]

    if (!previous && !model) {
      parameters.name = row.name.trim() || undefined
      parameters.context = Number(row.context) || undefined
      parameters.output = Number(row.output) || undefined
      parameters.input = row.input.length ? [...row.input] : parameters.input
      parameters.levels = row.levelsEdited ? [...row.levels] : row.levels.length ? [...row.levels] : parameters.levels
    }

    if (row.manualFields.includes("context")) {
      if (model) delete parameters.context
      else parameters.context = Number(row.context) || undefined
    }

    if (row.manualFields.includes("name") && (!model || previous?.parameters?.name !== undefined))
      parameters.name = row.name.trim() || undefined

    if (row.levelsEdited && (!model || previous?.parameters?.levels !== undefined)) parameters.levels = [...row.levels]
    entries[id] = { visible: row.visible ?? previous?.visible ?? true, parameters }
  }

  return entries
}

export function customProviderEditedEntry(
  draft: CustomProviderDraft,
  original: CustomProviderInfo | undefined,
  list: Readonly<Record<string, ConfigProvider.ModelEntry>>,
) {
  const entry = customProviderEntry({ ...draft, models: [] }, original)

  const models = Object.fromEntries(
    draft.models.flatMap((row) => {
      const id = row.id.trim()
      const saved = original?.models?.[id]

      if (!saved && !row.googleEdited) return []
      const model: CustomProviderModelEntry = { ...saved }
      const parameters = list[id]?.parameters

      if (row.googleEdited) {
        if (row.googleProtocolEdited) {
          model.package = row.googleProtocol === "generate" ? "@opencode/ai/providers/google" : undefined

          if (row.googleProtocol === "interactions") model.package = "@opencode/ai/providers/google/interactions"
        }

        const settings = { ...saved?.settings }

        if (row.googleProtocolEdited || row.googleVersionEdited) delete settings.googleApiVersion

        if (row.googleBaseEdited) delete settings.baseURL

        if ((row.googleProtocolEdited || row.googleVersionEdited) && row.googleProtocol === "generate" && row.googleVersion) settings.googleApiVersion = "v1beta"

        if (row.googleBaseEdited && row.googleBaseURL?.trim()) settings.baseURL = row.googleBaseURL.trim()

        model.settings = settings
      }

      if (row.manualFields.includes("name") && parameters?.name === undefined) model.name = row.name.trim() || undefined

      if (row.manualFields.includes("context")) {
        const limit = { ...saved?.limit, context: Number(row.context) || undefined }
        model.limit = limit
      }

      if (row.manualFields.includes("output") && parameters?.output === undefined)
        model.limit = { ...model.limit, output: Number(row.output) || undefined }

      if (row.levelsEdited && parameters?.levels === undefined)
        model.capabilities = { ...saved?.capabilities, reasoning: reasoningConfig(row.levels) }

      return [[id, model] as const]
    }),
  )

  return { ...entry, models }
}

function submit(state: Extract<CustomProviderFormState, { status: "editing" }>): CustomProviderFormTransition {
  if (!state.modelsLoaded) return { state, effects: [] }

  // A sign-in or a handover in flight owns the connection; a save now would write over it.
  if (customProviderFormBusy(state)) return { state, effects: [] }

  if (state.draft.models.some((row) => row.googleBaseEdited && row.googleBaseURL?.trim() && !isRequestURL(row.googleBaseURL.trim())))
    return { state: { ...state, issue: { kind: "validation", errors: { baseURL: "settings.providers.custom.error.urlInvalid" } } }, effects: [] }

  if (state.draft.models.some((row) => !isValidContext(row.context))) return { state, effects: [] }

  const connectionOnly =
    state.connectionOnly ||
    (state.mode === "add" &&
      state.preset &&
      !!state.draft.apiKey.trim() &&
      !!state.discoveredExisting &&
      state.draft.models.every(
        (row) => !row.id.trim() && !row.name.trim() && !row.context.trim() && !row.output.trim() && !row.levels.length,
      ))

  const errors: { -readonly [Field in keyof CustomProviderFormErrors]?: CustomProviderFormErrorKey } =
    customProviderFormErrors(state.draft)

  if (
    (connectionOnly || (state.mode === "edit" && state.modelsLoaded)) &&
    state.draft.models.every((row) => !row.id.trim() && !row.edited)
  )
    delete errors.models

  if (state.googleEndpointChoice) {
    if (state.draft.endpointMode === "official") delete errors.baseURL

    if (state.draft.endpointMode === "custom" && !state.draft.baseURL.trim())
      errors.baseURL = "settings.providerModels.urlRequired"
  }

  if (!state.preset && !state.draft.baseURL.trim()) errors.baseURL = "settings.providerModels.urlRequired"

  if (state.envMode && !state.draft.envVar.trim()) errors.envVar = "settings.providers.custom.error.envRequired"

  if (!state.envMode && state.mode === "add" && !state.draft.apiKey.trim())
    errors.apiKey = "settings.providers.custom.error.keyRequired"

  const endpointChanged = state.googleEndpointChoice
    ? !isGoogleEndpointUnchanged(state.draft, state.savedBaseURL)
    : state.draft.baseURL.trim() !== (state.original?.settings?.baseURL ?? "")

  if (state.accountEdit && !state.subscription && endpointChanged && !state.draft.apiKey.trim())
    errors.apiKey = "settings.providers.custom.error.keyRequired"

  if (Object.keys(errors).length > 0)
    return { state: { ...base(state), status: "editing", issue: { kind: "validation", errors } }, effects: [] }

  const attempt = state.attempt + 1
  const apiKey = state.envMode ? "" : state.draft.apiKey.trim()

  return {
    state: { ...base(state), status: "saving", attempt },
    effects: [
      {
        type: "save",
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
    draft.endpointMode !== state.draft.endpointMode ||
    draft.apiKey.trim() !== state.draft.apiKey.trim() ||
    draft.envVar.trim() !== state.draft.envVar.trim() ||
    draft.baseURL.trim() !== state.draft.baseURL.trim()

  return {
    state: {
      ...base(state),
      status: "editing",
      draft,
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
    googleEndpointChoice: state.googleEndpointChoice,
    envMode: state.envMode,
    connectionOnly: state.connectionOnly,
    connectionChecked: state.connectionChecked,
    accountEdit: state.accountEdit,
    subscription: state.subscription,
    credentialID: state.credentialID,
    relogin: state.relogin,
    replacedCredentialID: state.replacedCredentialID,
    credentialBefore: state.credentialBefore,
    modelReset: state.modelReset,
    modelsLoaded: state.modelsLoaded,
    modelsLoading: state.modelsLoading,
    editCredentialID: state.editCredentialID,
    savedList: state.savedList,
    savedRows: state.savedRows,
    savedBaseURL: state.savedBaseURL,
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
    {
      ...effect.draft,
      models: effect.draft.models.map((row) => {
        const filled = fillRow(row, state)

        if (!row.manualFields.includes("context") || row.context) return filled

        const context = modelParameters(
          undefined,
          library[row.id.trim()],
          row.discovered,
          suggestions[row.id.trim()],
        ).context

        return { ...filled, context: context === undefined ? "" : String(context) }
      }),
    },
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

function normalizeGoogleURL(url: string) {
  const trimmed = url.trim().replace(/\/+$/, "")

  return trimmed === "" || trimmed === GOOGLE_OFFICIAL_BASE_URL ? GOOGLE_OFFICIAL_BASE_URL : trimmed
}

export function isRequestURL(value: string) {
  if (!URL.canParse(value)) return false
  const protocol = new URL(value).protocol

  return protocol === "http:" || protocol === "https:"
}
