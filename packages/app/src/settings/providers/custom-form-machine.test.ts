import { expect, test } from "bun:test"
import {
  createCustomProviderFormState,
  customProviderAccountConfigChanged,
  customProviderCredentialRejected,
  customProviderEntry,
  customProviderEditedEntry,
  customProviderFetchReady,
  customProviderFormBusy,
  customProviderFormView,
  customProviderPreparedEntry,
  customProviderModelRowErrors,
  customProviderModelListPatch,
  effectiveGoogleBaseURL,
  isGoogleEndpointUnchanged,
  transitionCustomProviderForm,
  GOOGLE_OFFICIAL_BASE_URL,
  type CustomProviderFormEvent,
  type CustomProviderFormState,
} from "./custom-form-machine"

const error = new Error("offline")

test("account rows display catalog defaults without treating them as edits", () => {
  const initial = createCustomProviderFormState({ mode: "edit", providerID: "openai", accountEdit: true })
  const loading = transitionCustomProviderForm(initial, { type: "edit.loading" }).state

  const loaded = transitionCustomProviderForm(loading, {
    type: "edit.loaded",
    attempt: loading.attempt,
    list: { sol: { visible: true }, luna: { visible: true, parameters: { levels: [] } }, opus: { visible: true, parameters: { context: 1000000, levels: ["low", "medium", "high", "xhigh", "max"] } } },
    models: {},
    defaults: { sol: { context: 628000, levels: ["low", "high"] }, luna: { context: 400000, levels: ["high"] } },
  }).state

  expect(loaded.draft.models[0].context).toBe("628000")
  expect(loaded.draft.models[0].levels).toEqual(["low", "high"])
  expect(loaded.draft.models[1].context).toBe("400000")
  expect(loaded.draft.models[1].levels).toEqual([])
  expect(loaded.draft.models[2].context).toBe("1000000")
  expect(loaded.draft.models[2].levels).toEqual(["low", "medium", "high", "xhigh", "max"])
  expect(customProviderAccountConfigChanged(loaded)).toBe(false)
})

test("Google model protocol edits preserve other models and settings", () => {
  const definition = { models: {
    neon: { package: "@opencode/ai/providers/google", settings: { baseURL: "https://example.test/proxy/v1beta", extra: "keep" }, limit: { context: 64000 } },
    other: { limit: { context: 32000 } },
  } }

  const initial = createCustomProviderFormState({ mode: "edit", providerID: "google", envMode: true, definition })
  const loading = transitionCustomProviderForm(initial, { type: "edit.loading" }).state
  const loaded = transitionCustomProviderForm(loading, { type: "edit.loaded", attempt: loading.attempt }).state
  const edited = transitionCustomProviderForm(loaded, { type: "model.google.changed", index: 0, protocol: "generate", baseURL: "https://example.test/proxy", version: true }).state
  const result = customProviderEditedEntry(edited.draft, definition, {})

  expect(result.models.neon).toMatchObject({ package: "@opencode/ai/providers/google", settings: { baseURL: "https://example.test/proxy", googleApiVersion: "v1beta", extra: "keep" }, limit: { context: 64000 } })
  expect(result.models.other).toEqual(definition.models.other)

  const cleared = transitionCustomProviderForm(edited, { type: "model.google.changed", index: 0, protocol: "auto" }).state

  const automatic = customProviderEditedEntry(cleared.draft, definition, {})
  expect(automatic.models.neon.package).toBeUndefined()
  expect(automatic.models.neon.settings).toEqual({ baseURL: "https://example.test/proxy", extra: "keep" })
})

test("editing a Google base preserves an existing package alias", () => {
  const definition = { models: { neon: { package: "@ai-sdk/google", settings: { baseURL: "https://example.test/old", googleApiVersion: "v1beta", extra: "keep" } } } }
  const initial = createCustomProviderFormState({ mode: "edit", providerID: "google", envMode: true, definition })
  const loading = transitionCustomProviderForm(initial, { type: "edit.loading" }).state
  const loaded = transitionCustomProviderForm(loading, { type: "edit.loaded", attempt: loading.attempt }).state
  const edited = transitionCustomProviderForm(loaded, { type: "model.google.changed", index: 0, baseURL: "  https://example.test/new  " }).state
  const result = customProviderEditedEntry(edited.draft, definition, {})

  expect(result.models.neon.package).toBe("@ai-sdk/google")
  expect(result.models.neon.settings).toEqual({ baseURL: "https://example.test/new", googleApiVersion: "v1beta", extra: "keep" })
})

test("renaming or replacing the key leaves configuration alone but model changes do not", () => {
  const initial = createCustomProviderFormState({
    mode: "edit",
    providerID: "acme",
    presetName: "Old",
    accountEdit: true,
  })

  const loading = transitionCustomProviderForm(initial, { type: "edit.loading" }).state

  const loaded = transitionCustomProviderForm(loading, {
    type: "edit.loaded",
    attempt: loading.attempt,
    credentialID: "account",
    list: { model: { visible: true } },
  }).state

  const renamed = replay([{ type: "field.changed", field: "name", value: "New" }], loaded)

  expect(customProviderAccountConfigChanged(renamed)).toBe(false)
  expect(
    customProviderAccountConfigChanged(
      transitionCustomProviderForm(renamed, { type: "model.visibility", index: 0, visible: false }).state,
    ),
  ).toBe(true)
  expect(
    customProviderAccountConfigChanged(
      transitionCustomProviderForm(renamed, { type: "model.removed", index: 0 }).state,
    ),
  ).toBe(true)
  expect(
    customProviderAccountConfigChanged(
      transitionCustomProviderForm(renamed, { type: "field.changed", field: "apiKey", value: "key" }).state,
    ),
  ).toBe(false)
})

test("a discovered model saves its displayed parameters and honors a cleared context", () => {
  const initial = createCustomProviderFormState({
    mode: "edit",
    providerID: "acme",
    presetName: "Acme",
    accountEdit: true,
  })

  const loading = transitionCustomProviderForm(initial, { type: "edit.loading" }).state

  const loaded = transitionCustomProviderForm(loading, {
    type: "edit.loaded",
    attempt: loading.attempt,
    list: {},
  }).state

  const opened = transitionCustomProviderForm(loaded, { type: "models.fetch.opened" }).state

  const fetched = transitionCustomProviderForm(opened, {
    type: "models.fetch.succeeded",
    attempt: opened.attempt,
    models: [{ id: "new", name: "New", context: 64000, output: 4000, input: ["text"], levels: ["high"] }],
  }).state

  const selected = transitionCustomProviderForm(fetched, { type: "models.fetch.toggled", id: "new" }).state
  const applied = transitionCustomProviderForm(selected, { type: "models.fetch.applied" }).state

  expect(customProviderModelListPatch(applied.draft.models, {})).toEqual({
    new: {
      visible: true,
      parameters: { name: "New", context: 64000, output: 4000, input: ["text"], levels: ["high"] },
    },
  })

  const cleared = transitionCustomProviderForm(applied, {
    type: "model.changed",
    index: 0,
    field: "context",
    value: "",
  }).state

  expect(customProviderModelListPatch(cleared.draft.models, {}).new.parameters?.context).toBeUndefined()
})

test("account editing preserves its identity, visibility and address-key binding", () => {
  const initial = createCustomProviderFormState({
    mode: "edit",
    providerID: "acme",
    presetName: "Work",
    accountEdit: true,
    definition: { name: "Acme", settings: { baseURL: "https://old.test" } },
  })

  expect(initial.preset).toBe(false)
  const loading = transitionCustomProviderForm(initial, { type: "edit.loading" }).state

  const loaded = transitionCustomProviderForm(loading, {
    type: "edit.loaded",
    attempt: loading.attempt,
    credentialID: "target",
    list: { alpha: { visible: false, parameters: { context: 64000 } } },
  }).state

  const renamed = replay(
    [
      { type: "field.changed", field: "name", value: "Personal" },
      { type: "field.changed", field: "baseURL", value: "https://new.test" },
    ],
    loaded,
  )

  const rejected = transitionCustomProviderForm(renamed, { type: "submitted" })

  expect(rejected.effects).toEqual([])
  expect(customProviderFormView(rejected.state).errors.apiKey).toBe("settings.providers.custom.error.keyRequired")

  const changed = replay(
    [
      { type: "field.changed", field: "apiKey", value: "new-key" },
      { type: "model.visibility", index: 0, visible: true },
    ],
    rejected.state,
  )

  expect(changed.draft.id).toBe("acme")
  expect(customProviderModelListPatch(changed.draft.models, loaded.savedList ?? {})).toMatchObject({
    alpha: { visible: true, parameters: { context: 64000 } },
  })
  expect(transitionCustomProviderForm(changed, { type: "submitted" }).effects[0]).toMatchObject({
    type: "save",
    apiKey: "new-key",
  })
})

test("subscription account edits do not verify models with an API key", () => {
  const initial = createCustomProviderFormState({
    mode: "edit",
    providerID: "acme",
    presetName: "Subscription",
    accountEdit: true,
    subscription: true,
  })

  const loading = transitionCustomProviderForm(initial, { type: "edit.loading" }).state

  const loaded = transitionCustomProviderForm(loading, {
    type: "edit.loaded",
    attempt: loading.attempt,
    credentialID: "target",
    list: { model: { visible: true } },
  }).state

  expect(transitionCustomProviderForm(loaded, { type: "submitted" }).effects[0]).toMatchObject({
    type: "save",
  })
})

test("a preset account rename retains its saved models without verifying them", () => {
  const initial = createCustomProviderFormState({
    mode: "edit",
    providerID: "acme",
    presetName: "Old",
    accountEdit: true,
  })

  const loading = transitionCustomProviderForm(initial, { type: "edit.loading" }).state

  const loaded = transitionCustomProviderForm(loading, {
    type: "edit.loaded",
    attempt: loading.attempt,
    credentialID: "target",
    list: { model: { visible: true } },
  }).state

  const renamed = replay([{ type: "field.changed", field: "name", value: "New" }], loaded)

  expect(transitionCustomProviderForm(renamed, { type: "submitted" }).effects[0]).toMatchObject({
    type: "save",
  })
})

test("hiding a definition-only model creates a visibility entry", () => {
  const definition = { name: "Acme", models: { model: { name: "Model" } } }
  const initial = createCustomProviderFormState({ mode: "edit", providerID: "acme", definition, accountEdit: true })
  const loading = transitionCustomProviderForm(initial, { type: "edit.loading" }).state

  const loaded = transitionCustomProviderForm(loading, {
    type: "edit.loaded",
    attempt: loading.attempt,
    list: {},
  }).state

  const hidden = transitionCustomProviderForm(loaded, { type: "model.visibility", index: 0, visible: false }).state

  expect(customProviderModelListPatch(hidden.draft.models, {}, definition)).toEqual({ model: { visible: false } })
})

test("account loading replaces projected models with the selected credential's own definitions", () => {
  const initial = createCustomProviderFormState({
    mode: "edit",
    providerID: "acme",
    presetName: "Work",
    accountEdit: true,
    definition: { name: "Acme", models: { other: { name: "Other" } } },
  })

  const loading = transitionCustomProviderForm(initial, { type: "edit.loading" }).state

  const loaded = transitionCustomProviderForm(loading, {
    type: "edit.loaded",
    attempt: loading.attempt,
    credentialID: "work",
    models: { own: { name: "Own" } },
    list: {},
  }).state

  expect(loaded.draft.models.map((row) => row.id)).toEqual(["own"])
  expect(Object.keys(loaded.original?.models ?? {})).toEqual(["own"])
})

test("failed edit loading waits for retry and ignores stale results", () => {
  const initial = createCustomProviderFormState({ mode: "edit", providerID: "acme", definition: { name: "Acme" } })
  const first = transitionCustomProviderForm(initial, { type: "edit.loading" })
  expect(first.effects).toEqual([{ type: "edit.load", attempt: first.state.attempt }])
  const failed = transitionCustomProviderForm(first.state, { type: "edit.failed", attempt: first.state.attempt, error })
  expect(failed.state.modelsLoading).toBe(false)
  expect(customProviderFormView(failed.state).requestError).toBe(error)
  expect(transitionCustomProviderForm(failed.state, { type: "submitted" }).effects).toEqual([])
  expect(failed.effects).toEqual([])

  const retry = transitionCustomProviderForm(failed.state, { type: "edit.loading" })
  expect(retry.effects).toEqual([{ type: "edit.load", attempt: retry.state.attempt }])
  expect(
    transitionCustomProviderForm(retry.state, {
      type: "edit.loaded",
      attempt: first.state.attempt,
      credentialID: "old",
      list: { old: { visible: true } },
    }).state,
  ).toBe(retry.state)

  const loaded = transitionCustomProviderForm(retry.state, {
    type: "edit.loaded",
    attempt: retry.state.attempt,
    credentialID: "new",
    list: {},
  }).state

  expect(loaded.editCredentialID).toBe("new")
  expect(customProviderFormView(loaded).disabled).toBe(false)
  const disposed = transitionCustomProviderForm(retry.state, { type: "disposed" }).state
  expect(
    transitionCustomProviderForm(disposed, { type: "edit.failed", attempt: retry.state.attempt, error }).state,
  ).toBe(disposed)
})

test("only explicit credential rejections unlock a retry", () => {
  expect(customProviderCredentialRejected({ tag: "MockBadRequest" })).toBe(true)
  expect(customProviderCredentialRejected({ tag: "InvalidRequestError" })).toBe(true)
  expect(customProviderCredentialRejected({ status: 400 })).toBe(true)
  expect(customProviderCredentialRejected({ tag: "ClientError" })).toBe(false)
  expect(customProviderCredentialRejected({ tag: "TransportError" })).toBe(false)
})

test("editing a connection loads its model list and preserves hidden and unchanged parameters", () => {
  const initial = createCustomProviderFormState({
    mode: "edit",
    providerID: "acme",
    definition: { name: "Acme", settings: { baseURL: "https://acme.test" }, models: {} },
  })

  const loading = transitionCustomProviderForm(initial, { type: "edit.loading" }).state

  const list = {
    alpha: { visible: false, parameters: { name: "Alpha", context: 64000, levels: ["low", "high"], output: 1024 } },
    beta: { visible: true, parameters: { name: "Beta", context: 32000 } },
  }

  const loaded = transitionCustomProviderForm(loading, {
    type: "edit.loaded",
    attempt: loading.attempt,
    credentialID: "current",
    list,
  }).state

  expect(loaded.draft.models[0]).toMatchObject({
    id: "alpha",
    name: "Alpha",
    context: "64000",
    levels: ["low", "high"],
  })
  expect(customProviderModelListPatch(loaded.draft.models, list)).toEqual(list)

  const changed = transitionCustomProviderForm(loaded, {
    type: "model.changed",
    index: 0,
    field: "context",
    value: "128000",
  }).state

  expect(customProviderModelListPatch(changed.draft.models, list)).toEqual({
    ...list,
    alpha: { visible: false, parameters: { ...list.alpha.parameters, context: 128000 } },
  })
  const effect = transitionCustomProviderForm(changed, { type: "submitted" }).effects[0]
  expect(effect).toMatchObject({ type: "save" })
})

test("editing a provider with an empty connection list does not require a model", () => {
  const initial = createCustomProviderFormState({
    mode: "edit",
    providerID: "acme",
    definition: { name: "Acme", settings: { baseURL: "https://acme.test" }, models: {} },
  })

  const loading = transitionCustomProviderForm(initial, { type: "edit.loading" }).state

  const loaded = transitionCustomProviderForm(loading, {
    type: "edit.loaded",
    attempt: loading.attempt,
    credentialID: "current",
    list: {},
  }).state

  const result = transitionCustomProviderForm(loaded, { type: "submitted" })
  expect(result.effects[0]).toMatchObject({ type: "save" })
  expect(customProviderModelListPatch(loaded.draft.models, {})).toEqual({})
})

test("editing a legacy model preserves separate definition and list output parameters", () => {
  const definition = {
    name: "Acme",
    settings: { baseURL: "https://acme.test" },
    models: { alpha: { limit: { context: 16000, output: 4096 } } },
  }

  const list = { alpha: { visible: false, parameters: { output: 8192, context: 64000 } } }
  const initial = createCustomProviderFormState({ mode: "edit", providerID: "acme", definition })
  const loading = transitionCustomProviderForm(initial, { type: "edit.loading" }).state

  const loaded = transitionCustomProviderForm(loading, {
    type: "edit.loaded",
    attempt: loading.attempt,
    credentialID: "active",
    list,
  }).state

  const changed = transitionCustomProviderForm(loaded, {
    type: "model.changed",
    index: 0,
    field: "context",
    value: "32768",
  }).state

  expect(customProviderEditedEntry(changed.draft, definition, list).models.alpha.limit).toEqual({
    context: 32768,
    output: 4096,
  })
  expect(customProviderModelListPatch(changed.draft.models, list, definition)).toEqual({
    alpha: { visible: false, parameters: { output: 8192 } },
  })
})

test("a new custom connection keeps its provider and address but starts without its models", () => {
  const state = createCustomProviderFormState({
    mode: "add",
    connectionOnly: true,
    providerID: "acme",
    presetName: "Acme",
    definition: {
      name: "Acme",
      package: "@ai-sdk/anthropic",
      settings: { baseURL: "https://acme.test/v1" },
      models: { existing: { name: "Existing" } },
    },
  })

  expect(state.preset).toBe(false)
  expect(state.draft.baseURL).toBe("https://acme.test/v1")
  expect(state.draft.protocol).toBe("anthropic")
  expect(state.draft.models.map((row) => row.id)).toEqual([""])

  const edited = replay(
    [
      { type: "field.changed", field: "name", value: "Another" },
      { type: "field.changed", field: "apiKey", value: "secret" },
    ],
    state,
  )

  expect(edited.draft.id).toBe("acme")
  const result = transitionCustomProviderForm(edited, { type: "submitted" })
  expect(result.effects[0]).toMatchObject({ type: "save" })
})

test("an additional preset connection retries a rejected key and keeps the identified credential after a partial save", () => {
  const initial = createCustomProviderFormState({ mode: "add", providerID: "acme", presetName: "Acme" })
  const detected = transitionCustomProviderForm(initial, { type: "connection.detected", existing: true }).state
  const edited = replay([{ type: "field.changed", field: "apiKey", value: "bad" }], detected)
  const saving = transitionCustomProviderForm(edited, { type: "submitted" }).state

  const pending = transitionCustomProviderForm(saving, {
    type: "credential.creating",
    attempt: saving.attempt,
    ids: ["old"],
  }).state

  const rejected = transitionCustomProviderForm(pending, { type: "credential.rejected", attempt: saving.attempt }).state

  const failed = transitionCustomProviderForm(rejected, {
    type: "save.failed",
    attempt: saving.attempt,
    stage: "key",
    error,
  }).state

  expect(failed.credentialBefore).toBeUndefined()
  const retried = replay([{ type: "field.changed", field: "apiKey", value: "good" }], failed)
  const again = transitionCustomProviderForm(retried, { type: "submitted" }).state

  const identified = transitionCustomProviderForm(again, {
    type: "credential.created",
    attempt: again.attempt,
    credentialID: "new",
  }).state

  const written = transitionCustomProviderForm(identified, {
    type: "credential.models.saved",
    attempt: again.attempt,
  }).state

  const partial = transitionCustomProviderForm(written, { type: "save.failed", attempt: again.attempt, stage: "key", error }).state
  expect(partial.credentialID).toBe("new")
  expect(partial.modelReset).toBe(true)
  expect(transitionCustomProviderForm(partial, { type: "submitted" }).effects[0]).toMatchObject({
    type: "save",
    apiKey: undefined,
  })
})

test("an additional connection fills its rows from the catalog suggestion, not from the old connection's parameters", () => {
  const initial = createCustomProviderFormState({ mode: "add", providerID: "acme", presetName: "Acme" })

  const loaded = transitionCustomProviderForm(initial, {
    type: "library.loaded",
    library: { model: { context: 1000, name: "Old" } },
  }).state

  const detected = transitionCustomProviderForm(loaded, { type: "connection.detected", existing: true }).state

  const result = transitionCustomProviderForm(detected, {
    type: "model.changed",
    index: 0,
    field: "id",
    value: "model",
  })

  expect(result.effects).toEqual([{ type: "suggest", id: "model", providerID: "acme" }])
  expect(result.state.draft.models[0]).toMatchObject({ id: "model", name: "", context: "" })

  const suggested = transitionCustomProviderForm(result.state, {
    type: "model.suggested",
    id: "model",
    parameters: { context: 2000, name: "Catalog" },
  })

  expect(suggested.state.draft.models[0]).toMatchObject({ id: "model", name: "Catalog", context: "2000" })
})

test("fetched models in an account edit ask for catalog suggestions and take them", () => {
  const edit = createCustomProviderFormState({
    mode: "edit",
    providerID: "acme",
    presetName: "Acme",
    accountEdit: true,
  })

  const loading = transitionCustomProviderForm(edit, { type: "edit.loading" }).state

  const loaded = transitionCustomProviderForm(loading, {
    type: "edit.loaded",
    attempt: loading.attempt,
    list: {},
  }).state

  const opened = transitionCustomProviderForm(loaded, { type: "models.fetch.opened" }).state

  const fetched = replay(
    [
      {
        type: "models.fetch.succeeded",
        attempt: opened.attempt,
        models: [{ id: "model-a" }, { id: "model-b" }],
      },
      { type: "models.fetch.toggled", id: "model-a" },
      { type: "models.fetch.toggled", id: "model-b" },
    ],
    opened,
  )

  const applied = transitionCustomProviderForm(fetched, { type: "models.fetch.applied" })

  expect(applied.effects).toEqual([
    { type: "suggest", id: "model-a", providerID: "acme" },
    { type: "suggest", id: "model-b", providerID: "acme" },
  ])

  const suggested = transitionCustomProviderForm(applied.state, {
    type: "model.suggested",
    id: "model-b",
    parameters: { context: 64000, levels: ["low", "high"] },
  })

  expect(suggested.state.draft.models.find((row) => row.id === "model-b")).toMatchObject({
    context: "64000",
    levels: ["low", "high"],
  })
  expect(suggested.state.draft.models.find((row) => row.id === "model-a")).toMatchObject({ context: "" })
})

function replay(events: CustomProviderFormEvent[], state = createCustomProviderFormState({ mode: "add" })) {
  return events.reduce<CustomProviderFormState>(
    (current, event) => transitionCustomProviderForm(current, event).state,
    state,
  )
}

function loadEdit(state: CustomProviderFormState) {
  const loading = transitionCustomProviderForm(state, { type: "edit.loading" }).state

  return transitionCustomProviderForm(loading, { type: "edit.loaded", attempt: loading.attempt }).state
}

// A draft that passes validation: a name, a saved key, one model and a request URL. A full form starts with one row.
const ready = replay([
  { type: "field.changed", field: "name", value: "Acme" },
  { type: "model.changed", index: 0, field: "id", value: "acme-large" },
  { type: "field.changed", field: "baseURL", value: "https://acme.test/v1" },
  { type: "field.changed", field: "apiKey", value: " sk-secret " },
])

test("discovery applies a fallback path only when selected models are added to a new root connection", () => {
  const start = replay([
    { type: "field.changed", field: "baseURL", value: "http://127.0.0.1:8788" },
    { type: "field.changed", field: "apiKey", value: "secret" },
    { type: "models.fetch.opened" },
    { type: "models.fetch.succeeded", attempt: 1, models: [{ id: "claude" }], apiPath: "/v1" },
  ])

  expect(start.draft.baseURL).toBe("http://127.0.0.1:8788")

  const applied = replay([{ type: "models.fetch.toggled", id: "claude" }, { type: "models.fetch.applied" }], start)
  expect(applied.draft.baseURL).toBe("http://127.0.0.1:8788/v1")
  const cancelled = replay([{ type: "models.fetch.cancelled" }], start)
  expect(cancelled.draft.baseURL).toBe("http://127.0.0.1:8788")
  const changed = replay([{ type: "field.changed", field: "apiKey", value: "other" }, { type: "models.fetch.applied" }], start)
  expect(changed.draft.baseURL).toBe("http://127.0.0.1:8788")
})

test("context accepts exact values, blocks invalid drafts, and clears an old override", () => {
  const edit = loadEdit(
    createCustomProviderFormState({
      mode: "edit",
      providerID: "acme",
      definition: {
        name: "Acme",
        settings: { baseURL: "https://acme.test/v1" },
        models: { model: { limit: { context: 200000, output: 4096 }, settings: { temperature: 0.5 } } },
      },
    }),
  )

  const invalid = replay([{ type: "model.changed", index: 0, field: "context", value: "1.5" }], edit)
  expect(transitionCustomProviderForm(invalid, { type: "submitted" }).effects).toEqual([])

  const exact = replay([{ type: "model.changed", index: 0, field: "context", value: "32768" }], edit)
  expect(customProviderEntry(exact.draft, edit.original).models?.model?.limit).toEqual({
    context: 32768,
    output: 4096,
  })

  const cleared = replay([{ type: "model.changed", index: 0, field: "context", value: "" }], edit)
  const effect = transitionCustomProviderForm(cleared, { type: "submitted" }).effects[0]

  if (effect?.type !== "save") throw new Error("expected save")
  expect(customProviderPreparedEntry(effect, {}, {}).models?.model).toMatchObject({
    limit: { output: 4096 },
    settings: { temperature: 0.5 },
  })
  expect(customProviderPreparedEntry(effect, {}, {}).models?.model?.limit?.context).toBeUndefined()
  expect(customProviderPreparedEntry(effect, { model: { context: 64000 } }, {}).models?.model?.limit?.context).toBe(
    64000,
  )
})

test("a display name slugs into the id until the id is typed", () => {
  const named = replay([{ type: "field.changed", field: "name", value: "My Provider!" }])

  expect(named).toMatchObject({ draft: { name: "My Provider!", id: "my-provider" } })

  const typed = replay(
    [
      { type: "field.changed", field: "id", value: "acme.cloud" },
      { type: "field.changed", field: "name", value: "Renamed" },
    ],
    named,
  )

  expect(typed).toMatchObject({ draft: { name: "Renamed", id: "acme.cloud" } })
})

test("a name written entirely in Chinese still names the provider", () => {
  const named = replay([{ type: "field.changed", field: "name", value: "示例服务" }])

  expect(named.draft.id).toMatch(/^provider-[0-9a-f-]+$/)
})

test("an edit keeps the id it started from", () => {
  const edit = createCustomProviderFormState({ mode: "edit", providerID: "acme", definition: { name: "Acme" } })

  expect(transitionCustomProviderForm(edit, { type: "field.changed", field: "id", value: "other" })).toEqual({
    state: edit,
    effects: [],
  })
})

test("a saved key makes discovery available only at the unchanged address", () => {
  const url = "https://acme.test/v1"

  const edit = createCustomProviderFormState({
    mode: "edit",
    providerID: "acme",
    definition: { settings: { baseURL: url } },
  })

  expect(customProviderFetchReady(edit.draft, url)).toBeTrue()
  expect(customProviderFetchReady({ ...edit.draft, baseURL: `${url}/other` }, url)).toBeFalse()
})

test("a submit with problems stays editable and starts nothing", () => {
  const empty = transitionCustomProviderForm(createCustomProviderFormState({ mode: "add" }), { type: "submitted" })

  expect(empty.effects).toEqual([])
  expect(empty.state.status).toBe("editing")
  expect(customProviderFormView(empty.state).errors).toMatchObject({
    name: "settings.providers.custom.error.nameRequired",
    id: "settings.providers.custom.error.idRequired",
    baseURL: "settings.providerModels.urlRequired",
    models: "settings.providers.custom.error.modelRequired",
    apiKey: "settings.providers.custom.error.keyRequired",
  })

  const invalid = replay([{ type: "field.changed", field: "baseURL", value: "acme.test" }], ready)

  expect(
    customProviderFormView(transitionCustomProviderForm(invalid, { type: "submitted" }).state).errors,
  ).toMatchObject({ baseURL: "settings.providers.custom.error.urlInvalid" })
})

test("a repeated model ID is reported on the row that repeats it", () => {
  const duplicated = replay(
    [
      { type: "model.changed", index: 0, field: "id", value: "acme-large" },
      { type: "model.added" },
      { type: "model.changed", index: 1, field: "id", value: "acme-large" },
    ],
    ready,
  )

  expect(customProviderModelRowErrors(duplicated.draft.models)).toEqual([
    undefined,
    "settings.providers.custom.error.modelDuplicate",
  ])

  const submit = transitionCustomProviderForm(duplicated, { type: "submitted" })

  expect(submit.effects).toEqual([])
  expect(customProviderFormView(submit.state).errors).toMatchObject({
    models: "settings.providers.custom.error.modelDuplicate",
  })

  const fixed = replay([{ type: "model.changed", index: 1, field: "id", value: "acme-small" }], duplicated)

  expect(transitionCustomProviderForm(fixed, { type: "submitted" }).state.status).toBe("saving")
})

test("a save writes the context and the chosen thinking strengths, with max independent of xhigh", () => {
  const chosen = replay(
    [
      { type: "model.level.toggled", index: 0, level: "max" },
      { type: "model.level.toggled", index: 0, level: "high" },
      { type: "model.level.toggled", index: 0, level: "xhigh" },
      { type: "model.level.toggled", index: 0, level: "low" },
      { type: "model.level.toggled", index: 0, level: "low" },
      { type: "model.changed", index: 0, field: "context", value: "256000" },
      { type: "model.changed", index: 0, field: "name", value: "Acme Large" },
    ],
    ready,
  )

  expect(chosen.draft.models[0].levels).toEqual(["high", "xhigh", "max"])

  expect(customProviderEntry(chosen.draft)).toMatchObject({
    models: {
      "acme-large": {
        name: "Acme Large",
        limit: { context: 256000 },
        capabilities: { reasoning: { supported: true, effort: ["high", "xhigh", "max"] } },
      },
    },
  })
})

test("choosing off writes the reasoning toggle; choosing none writes no reasoning support", () => {
  const off = replay([{ type: "model.level.toggled", index: 0, level: "none" }], ready)

  expect(customProviderEntry(off.draft)).toMatchObject({
    models: { "acme-large": { capabilities: { reasoning: { supported: true, toggle: true } } } },
  })

  expect(customProviderEntry(ready.draft).models?.["acme-large"].capabilities?.reasoning).toBeUndefined()
})

test("fetching models adds the selected ones, never overwrites a hand-written row, and skips an ID already present", () => {
  const typed = replay([{ type: "model.changed", index: 0, field: "id", value: "studio:lite" }], ready)

  expect(customProviderFormView(typed).fetch).toBeUndefined()

  const opened = replay(
    [
      { type: "models.fetch.opened" },
      {
        type: "models.fetch.succeeded",
        attempt: 1,
        models: [{ id: "studio:lite" }, { id: "studio-pro", name: "Studio Pro", context: 200000 }, { id: "saved" }],
        added: ["saved"],
      },
    ],
    typed,
  )

  expect(customProviderFormView(opened).fetch?.status).toBe("ready")

  const selected = replay(
    [
      { type: "models.fetch.toggled", id: "studio:lite" },
      { type: "models.fetch.toggled", id: "saved" },
      { type: "models.fetch.toggled", id: "studio-pro" },
    ],
    opened,
  )

  expect(customProviderFormView(selected).fetch).toMatchObject({
    added: ["studio:lite"],
    selected: ["saved", "studio-pro"],
  })

  const applied = replay([{ type: "models.fetch.applied" }], selected)

  expect(applied.draft.models.map((row) => row.id)).toEqual(["studio:lite", "studio-pro", "saved"])
  expect(applied.draft.models[0].name).toBe("")
  expect(applied.draft.models[1]).toMatchObject({ name: "Studio Pro", context: "200000" })
  expect(customProviderFormView(applied).fetch).toBeUndefined()
})

test("an untouched blank row makes way for fetched models", () => {
  const blank = replay([
    { type: "field.changed", field: "name", value: "Acme" },
    { type: "field.changed", field: "baseURL", value: "https://acme.test/v1" },
    { type: "field.changed", field: "apiKey", value: "sk-secret" },
  ])

  const opened = replay(
    [{ type: "models.fetch.opened" }, { type: "models.fetch.succeeded", attempt: 1, models: [{ id: "studio-max" }] }],
    blank,
  )

  const applied = replay([{ type: "models.fetch.toggled", id: "studio-max" }, { type: "models.fetch.applied" }], opened)

  expect(applied.draft.models.map((row) => row.id)).toEqual(["studio-max"])
})

test("an edit that removed a model lets the fetch re-add it instead of marking it already-added", () => {
  const initial = createCustomProviderFormState({
    mode: "edit",
    providerID: "acme",
    definition: {
      name: "Acme",
      settings: { baseURL: "https://acme.test/v1" },
      models: {
        "DeepSeek-Flash": { name: "DeepSeek Flash" },
        "MiniMax-M4": { name: "MiniMax M4" },
        "MiniMax-M3.1-Flash": { name: "MiniMax M3.1 Flash" },
      },
    },
  })

  const loading = transitionCustomProviderForm(initial, { type: "edit.loading" }).state

  const loaded = transitionCustomProviderForm(loading, {
    type: "edit.loaded",
    attempt: loading.attempt,
    credentialID: "current",
    list: {
      "DeepSeek-Flash": { visible: true },
      "MiniMax-M4": { visible: true },
      "MiniMax-M3.1-Flash": { visible: true },
    },
  }).state

  // Removing one model from the form leaves the server's saved list untouched until the save.
  const removed = transitionCustomProviderForm(loaded, { type: "model.removed", index: 1 }).state

  const opened = transitionCustomProviderForm(removed, { type: "models.fetch.opened" }).state

  const fetched = transitionCustomProviderForm(opened, {
    type: "models.fetch.succeeded",
    attempt: opened.attempt,
    models: [{ id: "DeepSeek-Flash" }, { id: "MiniMax-M4" }, { id: "MiniMax-M3.1-Flash" }],
    added: ["DeepSeek-Flash", "MiniMax-M4", "MiniMax-M3.1-Flash"],
  }).state

  // The removed model is no longer "already added"; the two still in the form stay "already added".
  expect(customProviderFormView(fetched).fetch).toMatchObject({
    added: ["DeepSeek-Flash", "MiniMax-M3.1-Flash"],
  })

  const selected = replay([{ type: "models.fetch.toggled", id: "MiniMax-M4" }], fetched)

  expect(customProviderFormView(selected).fetch).toMatchObject({
    selected: ["MiniMax-M4"],
  })

  const applied = transitionCustomProviderForm(selected, { type: "models.fetch.applied" }).state

  // The removed model is back, and nothing was dropped or duplicated.
  expect(applied.draft.models.map((row) => row.id)).toEqual([
    "DeepSeek-Flash",
    "MiniMax-M3.1-Flash",
    "MiniMax-M4",
  ])
})

test("discovery failure, cancellation and late responses leave manual entries intact", () => {
  const started = transitionCustomProviderForm(ready, { type: "models.fetch.opened" })
  expect(started.effects).toMatchObject([{ type: "discover", attempt: 1 }])
  const failed = transitionCustomProviderForm(started.state, { type: "models.fetch.failed", attempt: 1, error }).state
  expect(customProviderFormView(failed).fetch).toMatchObject({ status: "failed", error })
  expect(failed.draft.models[0].id).toBe("acme-large")
  const cancelled = transitionCustomProviderForm(failed, { type: "models.fetch.cancelled" }).state
  const restarted = transitionCustomProviderForm(cancelled, { type: "models.fetch.opened" }).state
  expect(
    transitionCustomProviderForm(restarted, { type: "models.fetch.succeeded", attempt: 1, models: [] }).state,
  ).toBe(restarted)
  const disposed = transitionCustomProviderForm(restarted, { type: "disposed" }).state
  expect(transitionCustomProviderForm(disposed, { type: "models.fetch.failed", attempt: 2, error }).state).toBe(
    disposed,
  )
})

test("a failed fetch reports outside the form and the model list opens only when the models arrive", () => {
  const started = transitionCustomProviderForm(ready, { type: "models.fetch.opened" })
  // The button loads while the request runs; neither the list nor the report opens yet.
  expect(started.effects).toMatchObject([{ type: "discover", attempt: 1 }])

  const failed = transitionCustomProviderForm(started.state, { type: "models.fetch.failed", attempt: 1, error })
  expect(failed.effects).toEqual([{ type: "models.fetch.notify", attempt: 1, error }])
  expect(customProviderFormView(failed.state).fetch).toMatchObject({ status: "failed", error })

  // The failed attempt restarts from the same button, and the stale failure of the old attempt changes nothing.
  const retry = transitionCustomProviderForm(failed.state, { type: "models.fetch.opened" })
  expect(retry.effects).toMatchObject([{ type: "discover", attempt: 2 }])
  expect(customProviderFormView(retry.state).fetch).toMatchObject({ status: "loading", attempt: 2 })
  expect(
    transitionCustomProviderForm(retry.state, { type: "models.fetch.failed", attempt: 1, error }).state,
  ).toBe(retry.state)

  const succeeded = transitionCustomProviderForm(retry.state, {
    type: "models.fetch.succeeded",
    attempt: 2,
    models: [{ id: "acme-large" }],
  })

  expect(succeeded.effects).toEqual([{ type: "models.fetch.dialog" }])
})

test("re-login signs in, hands the models over, and refetches with the replacement credential", () => {
  // Only a subscription connection offers re-login.
  expect(transitionCustomProviderForm(ready, { type: "relogin.requested" }).state).toBe(ready)

  const subscription = replay(
    [
      { type: "field.changed", field: "name", value: "Acme" },
      { type: "model.changed", index: 0, field: "id", value: "acme-large" },
      { type: "field.changed", field: "baseURL", value: "https://acme.test/v1" },
      { type: "field.changed", field: "apiKey", value: "sk-secret" },
    ],
    createCustomProviderFormState({ mode: "add", subscription: true }),
  )

  const requested = transitionCustomProviderForm(subscription, { type: "relogin.requested" })
  expect(requested.effects).toEqual([{ type: "relogin.open", attempt: 1 }])
  expect(requested.state.relogin).toMatchObject({ status: "signing", attempt: 1 })
  // A second request while the sign-in runs changes nothing, and a save cannot overtake it.
  expect(transitionCustomProviderForm(requested.state, { type: "relogin.requested" }).state).toBe(requested.state)
  expect(customProviderFormBusy(requested.state)).toBe(true)
  expect(transitionCustomProviderForm(requested.state, { type: "submitted" }).effects).toEqual([])

  const signedIn = transitionCustomProviderForm(requested.state, { type: "relogin.signed-in", attempt: 1 })
  expect(signedIn.effects).toEqual([{ type: "relogin.takeover", attempt: 1 }])
  expect(signedIn.state.relogin).toMatchObject({ status: "taking-over" })

  const taken = transitionCustomProviderForm(signedIn.state, {
    type: "relogin.takeover.succeeded",
    attempt: 1,
    credentialID: "cred_new",
  })

  expect(taken.state.relogin).toBeUndefined()
  expect(taken.state.replacedCredentialID).toBe("cred_new")
  // The fetch retries itself with the replacement credential.
  expect(taken.effects).toEqual([{ type: "discover", attempt: 2, draft: taken.state.draft }])
  expect(customProviderFormView(taken.state).fetch).toMatchObject({ status: "loading", attempt: 2 })

  const fetched = transitionCustomProviderForm(taken.state, {
    type: "models.fetch.succeeded",
    attempt: 2,
    models: [{ id: "acme-large" }],
  })

  expect(fetched.effects).toEqual([{ type: "models.fetch.dialog" }])
})

test("a failed handover keeps the old connection, reports, and retries with the credential it made", () => {
  const subscription = createCustomProviderFormState({
    mode: "edit",
    providerID: "acme",
    accountEdit: true,
    subscription: true,
  })

  const failedFetch = replay(
    [{ type: "models.fetch.opened" }, { type: "models.fetch.failed", attempt: 1, error }],
    subscription,
  )

  const requested = transitionCustomProviderForm(failedFetch, { type: "relogin.requested" })
  // The failed fetch already took attempt 1, so this sign-in and its handover run on attempt 2.
  const signedIn = transitionCustomProviderForm(requested.state, { type: "relogin.signed-in", attempt: 2 })

  const failed = transitionCustomProviderForm(signedIn.state, {
    type: "relogin.takeover.failed",
    attempt: 2,
    credentialID: "cred_new",
    error,
  })

  expect(failed.effects).toEqual([{ type: "relogin.notify.failed", attempt: 2, error }])
  expect(failed.state.relogin).toMatchObject({ status: "failed", credentialID: "cred_new" })

  // The retry hands the already created credential over again; the fetch failure is still on the form.
  const retry = transitionCustomProviderForm(failed.state, { type: "relogin.requested" })
  expect(retry.effects).toEqual([{ type: "relogin.takeover", attempt: 3, credentialID: "cred_new" }])
  expect(customProviderFormView(retry.state).fetch).toMatchObject({ status: "failed", error })
  // The retried handover runs as work in flight, like the first one did.
  expect(customProviderFormBusy(retry.state)).toBe(true)

  // A late success from the failed attempt is ignored.
  expect(
    transitionCustomProviderForm(retry.state, {
      type: "relogin.takeover.succeeded",
      attempt: 2,
      credentialID: "cred_new",
    }).state,
  ).toBe(retry.state)
})

test("cancelling the sign-in keeps the connection and reports the fetch failure again", () => {
  const subscription = createCustomProviderFormState({
    mode: "edit",
    providerID: "acme",
    accountEdit: true,
    subscription: true,
  })

  const failedFetch = replay(
    [{ type: "models.fetch.opened" }, { type: "models.fetch.failed", attempt: 1, error }],
    subscription,
  )

  const requested = transitionCustomProviderForm(failedFetch, { type: "relogin.requested" })

  const cancelled = transitionCustomProviderForm(requested.state, { type: "relogin.cancelled", attempt: 2 })
  expect(cancelled.effects).toEqual([{ type: "models.fetch.notify", attempt: 1, error }])
  expect(cancelled.state.relogin).toBeUndefined()
  expect(customProviderFormView(cancelled.state).fetch).toMatchObject({ status: "failed", error })

  // A cancel that arrives after the sign-in finished changes nothing.
  const signedIn = transitionCustomProviderForm(requested.state, { type: "relogin.signed-in", attempt: 2 })
  expect(transitionCustomProviderForm(signedIn.state, { type: "relogin.cancelled", attempt: 2 }).state).toBe(
    signedIn.state,
  )
})

test("an immediate save fills missing parameters without replacing manual values", () => {
  const typed = replay([{ type: "model.changed", index: 0, field: "output", value: "600" }], ready)
  const effect = transitionCustomProviderForm(typed, { type: "submitted" }).effects[0]

  if (effect.type !== "save") throw new Error("expected save")

  const entry = customProviderPreparedEntry(
    effect,
    { "acme-large": { context: 8000 } },
    {
      "acme-large": { context: 4000, output: 200, input: ["text"] },
    },
  )

  expect(entry.models?.["acme-large"]).toMatchObject({
    limit: { context: 8000, output: 600 },
    capabilities: { input: ["text"] },
  })

  const cleared = replay(
    [
      { type: "model.suggested", id: "acme-large", parameters: { context: 64000 } },
      { type: "model.changed", index: 0, field: "context", value: "" },
    ],
    typed,
  )

  expect(cleared.draft.models[0].context).toBe("")
})

test("manual edits outrank personal, discovered and built-in parameters and saving preserves advanced settings", () => {
  const original = {
    name: "Acme",
    models: { old: { limit: { context: 1000, output: 100 }, settings: { temperature: 0.5 } } },
  }

  const edit = loadEdit(createCustomProviderFormState({ mode: "edit", providerID: "acme", definition: original }))

  const enriched = replay(
    [
      { type: "library.loaded", library: { new: { context: 4000, output: 300 } } },
      { type: "model.added" },
      { type: "model.changed", index: 1, field: "id", value: "new" },
      { type: "model.suggested", id: "new", parameters: { context: 2000, output: 200, input: ["text"] } },
      { type: "model.changed", index: 1, field: "output", value: "500" },
    ],
    edit,
  )

  expect(enriched.draft.models[1]).toMatchObject({ context: "4000", output: "500", input: ["text"] })
  expect(customProviderEntry(enriched.draft, original).models).toMatchObject({
    old: { limit: { context: 1000, output: 100 }, settings: { temperature: 0.5 } },
    new: { limit: { context: 4000, output: 500 }, capabilities: { input: ["text"] } },
  })

  const removed = replay(
    [
      { type: "model.removed", index: 0 },
      { type: "field.changed", field: "baseURL", value: "https://acme.test" },
    ],
    enriched,
  )

  expect(transitionCustomProviderForm(removed, { type: "submitted" }).effects).toMatchObject([
    { visibility: { old: { visible: false }, new: { visible: true } } },
  ])
})

test("removing the last model row leaves a blank one to type in", () => {
  const removed = replay([{ type: "model.removed", index: 0 }], ready)

  expect(removed.draft.models).toHaveLength(1)
  expect(removed.draft.models[0]).toMatchObject({ id: "", name: "", context: "", levels: [] })
})

test("each protocol saves the npm package its requests speak", () => {
  const save = (protocol: "openai" | "openai-responses" | "anthropic" | "google") => {
    const draft = replay([{ type: "protocol.changed", protocol }], ready)

    return transitionCustomProviderForm(draft, { type: "submitted" }).effects[0]
  }

  expect(save("openai")).toMatchObject({ entry: { package: "@ai-sdk/openai-compatible" } })
  expect(save("openai-responses")).toMatchObject({ entry: { package: "@ai-sdk/openai" } })
  expect(save("anthropic")).toMatchObject({ entry: { package: "@ai-sdk/anthropic" } })
  expect(save("google")).toMatchObject({ entry: { package: "@ai-sdk/google" } })
})

test("editing reads the protocol from a saved npm, native or aisdk package", () => {
  const edit = (pkg: string) =>
    createCustomProviderFormState({ mode: "edit", providerID: "acme", definition: { package: pkg } }).draft.protocol

  expect(edit("@ai-sdk/openai")).toBe("openai-responses")
  expect(edit("aisdk:@ai-sdk/anthropic")).toBe("anthropic")
  expect(edit("@opencode/ai/providers/google")).toBe("google")
  expect(edit("@ai-sdk/openai-compatible")).toBe("openai")
  expect(edit("@custom/unknown")).toBe("openai")
})

test("adding or editing starts with one blank row to type in", () => {
  for (const state of [
    createCustomProviderFormState({ mode: "add" }),
    createCustomProviderFormState({ mode: "edit", providerID: "acme", definition: { name: "Acme" } }),
  ]) {
    expect(state.draft.models).toHaveLength(1)
    expect(state.draft.models[0]).toMatchObject({ id: "", name: "", context: "", levels: [] })
  }
})

test("a submit claims the save at once, and a second submit while it runs starts nothing", () => {
  const submitted = transitionCustomProviderForm(ready, { type: "submitted" })

  expect(submitted.state.status).toBe("saving")
  expect(submitted.effects).toMatchObject([
    {
      type: "save",
      attempt: 1,
      id: "acme",
      entry: {
        name: "Acme",
        package: "@ai-sdk/openai-compatible",
        settings: { baseURL: "https://acme.test/v1" },
        models: {
          "acme-large": { capabilities: {} },
        },
      },
      apiKey: "sk-secret",
    },
  ])
  expect(transitionCustomProviderForm(submitted.state, { type: "submitted" })).toEqual({
    state: submitted.state,
    effects: [],
  })
  expect(
    transitionCustomProviderForm(submitted.state, { type: "field.changed", field: "name", value: "Other" }),
  ).toEqual({ state: submitted.state, effects: [] })
})

test("a failed config or credential write keeps the draft available for retry", () => {
  const submitted = transitionCustomProviderForm(ready, { type: "submitted" }).state

  const config = transitionCustomProviderForm(submitted, {
    type: "save.failed",
    attempt: 1,
    stage: "config",
    error,
  })

  expect(config.state.status).toBe("editing")
  expect(config.effects).toEqual([])
  expect(customProviderFormView(config.state).requestError).toBe(error)

  const key = transitionCustomProviderForm(submitted, { type: "save.failed", attempt: 1, stage: "key", error })

  expect(key.state.status).toBe("editing")
  expect(key.effects).toEqual([{ type: "catalog.refresh" }])
  expect(customProviderFormView(key.state).requestError).toBe(error)

  const saved = transitionCustomProviderForm(submitted, { type: "save.succeeded", attempt: 1 })

  expect(saved.state.status).toBe("saved")
  expect(saved.effects).toEqual([{ type: "saved", id: "acme" }])
})

test("renaming a preset keeps its integration ID and uses the server's endpoint", () => {
  const preset = createCustomProviderFormState({ mode: "add", providerID: "openai", presetName: "OpenAI" })
  expect(preset.draft.name).toBe("OpenAI")

  const named = replay(
    [
      { type: "field.changed", field: "name", value: "Work AI" },
      { type: "field.changed", field: "apiKey", value: "test" },
      { type: "model.changed", index: 0, field: "id", value: "small" },
    ],
    preset,
  )

  expect(transitionCustomProviderForm(named, { type: "submitted" }).effects).toMatchObject([
    { type: "save", id: "openai" },
  ])
})

test("a preset can save only a new connection after discovery finds an already saved model", () => {
  const preset = replay(
    [{ type: "field.changed", field: "apiKey", value: "new-key" }],
    createCustomProviderFormState({ mode: "add", providerID: "openai", presetName: "OpenAI" }),
  )

  const discovered = replay(
    [
      { type: "models.fetch.opened" },
      { type: "models.fetch.succeeded", attempt: 1, models: [{ id: "saved" }], added: ["saved"] },
      { type: "models.fetch.cancelled" },
      { type: "field.changed", field: "name", value: "Work AI" },
    ],
    preset,
  )

  expect(transitionCustomProviderForm(discovered, { type: "submitted" }).effects).toMatchObject([
    { type: "save", connectionOnly: true, apiKey: "new-key", visibility: {} },
  ])

  for (const field of ["apiKey", "baseURL"] as const) {
    const changed = replay([{ type: "field.changed", field, value: "different" }], discovered)
    expect(transitionCustomProviderForm(changed, { type: "submitted" }).effects).toEqual([])
  }

  const cleared = replay([{ type: "field.changed", field: "apiKey", value: "" }], discovered)
  expect(
    customProviderFormView(transitionCustomProviderForm(cleared, { type: "submitted" }).state).errors,
  ).toMatchObject({
    apiKey: "settings.providers.custom.error.keyRequired",
    models: "settings.providers.custom.error.modelRequired",
  })

  const typed = replay([{ type: "model.changed", index: 0, field: "name", value: "Incomplete" }], discovered)
  expect(transitionCustomProviderForm(typed, { type: "submitted" }).effects).toEqual([])

  const newModel = replay([{ type: "model.changed", index: 0, field: "id", value: "new-model" }], discovered)
  expect(transitionCustomProviderForm(newModel, { type: "submitted" }).effects).toMatchObject([
    { connectionOnly: false },
  ])
})

test("discovery without a saved model, a stale result, or an edited custom provider cannot skip model validation", () => {
  const preset = replay(
    [{ type: "field.changed", field: "apiKey", value: "new-key" }],
    createCustomProviderFormState({ mode: "add", providerID: "openai", presetName: "OpenAI" }),
  )

  for (const result of [
    { type: "models.fetch.succeeded", attempt: 1, models: [{ id: "other" }], added: ["saved"] },
    { type: "models.fetch.succeeded", attempt: 2, models: [{ id: "saved" }], added: ["saved"] },
    { type: "models.fetch.failed", attempt: 1, error },
  ] as const) {
    const state = replay([{ type: "models.fetch.opened" }, result, { type: "models.fetch.cancelled" }], preset)
    expect(transitionCustomProviderForm(state, { type: "submitted" }).effects).toEqual([])
  }

  const edit = replay(
    [
      { type: "field.changed", field: "apiKey", value: "new-key" },
      { type: "models.fetch.opened" },
      { type: "models.fetch.succeeded", attempt: 1, models: [{ id: "saved" }], added: ["saved"] },
      { type: "models.fetch.cancelled" },
    ],
    createCustomProviderFormState({
      mode: "edit",
      providerID: "acme",
      definition: { name: "Acme", settings: { baseURL: "https://acme.test" } },
    }),
  )

  expect(transitionCustomProviderForm(edit, { type: "submitted" }).effects).toEqual([])
})

test("a result that is not for the running attempt, or that arrives after the dialog closed, only refreshes", () => {
  const submitted = transitionCustomProviderForm(ready, { type: "submitted" }).state

  expect(transitionCustomProviderForm(submitted, { type: "save.succeeded", attempt: 2 })).toEqual({
    state: submitted,
    effects: [{ type: "catalog.refresh" }],
  })
  expect(transitionCustomProviderForm(submitted, { type: "save.failed", attempt: 2, stage: "config", error })).toEqual({
    state: submitted,
    effects: [],
  })

  const disposed = transitionCustomProviderForm(submitted, { type: "disposed" }).state

  expect(disposed.status).toBe("disposed")
  expect(transitionCustomProviderForm(disposed, { type: "submitted" })).toEqual({ state: disposed, effects: [] })
  expect(transitionCustomProviderForm(disposed, { type: "save.succeeded", attempt: 1 })).toEqual({
    state: disposed,
    effects: [{ type: "catalog.refresh" }],
  })
  expect(transitionCustomProviderForm(disposed, { type: "save.failed", attempt: 1, stage: "config", error })).toEqual({
    state: disposed,
    effects: [],
  })
})

test("a save keeps what the form does not ask about and drops a cleared request URL", () => {
  const definition = {
    name: "Acme",
    env: ["ACME_KEY"],
    headers: { "x-team": "acme" },
    settings: { baseURL: "https://old.test/v1", timeout: 30 },
    models: { "acme-large": { name: "Acme Large", limit: { context: 1000 } } },
  }

  const edit = replay(
    [
      { type: "field.changed", field: "baseURL", value: "" },
      { type: "model.changed", index: 0, field: "name", value: "Acme XL" },
    ],
    createCustomProviderFormState({ mode: "edit", providerID: "acme", definition }),
  )

  expect(customProviderEntry(edit.draft, edit.original)).toEqual({
    name: "Acme",
    package: "@ai-sdk/openai-compatible",
    env: ["ACME_KEY"],
    headers: { "x-team": "acme" },
    settings: { timeout: 30 },
    models: {
      "acme-large": {
        name: "Acme XL",
        limit: { context: 1000 },
        capabilities: {},
      },
    },
  })
})

test("editing an env-connected preset pre-fills the env var, loads model_list, and saves without creating a key credential", () => {
  const initial = createCustomProviderFormState({
    mode: "edit",
    envMode: true,
    defaultEnv: "GEMINI_API_KEY",
    providerID: "google",
    presetName: "Google",
  })

  expect(initial.preset).toBe(true)
  expect(initial.envMode).toBe(true)
  expect(initial.connectionChecked).toBe(true)
  expect(initial.draft.envVar).toBe("GEMINI_API_KEY")
  expect(initial.draft.name).toBe("Google")

  const loaded = replay(
    [
      { type: "edit.loading" },
      {
        type: "edit.loaded",
        attempt: 1,
        list: { "gemini-2.5-pro": { visible: true, parameters: { name: "Gemini 2.5 Pro", context: 1000000 } } },
      },
    ],
    initial,
  )

  expect(loaded.draft.models).toHaveLength(1)
  expect(loaded.draft.models[0]).toMatchObject({ id: "gemini-2.5-pro", name: "Gemini 2.5 Pro", context: "1000000" })

  const cleared = replay([{ type: "field.changed", field: "envVar", value: "" }], loaded)
  expect(
    customProviderFormView(transitionCustomProviderForm(cleared, { type: "submitted" }).state).errors,
  ).toMatchObject({ envVar: "settings.providers.custom.error.envRequired" })

  const renamed = replay([{ type: "field.changed", field: "envVar", value: "MY_GEMINI_KEY" }], loaded)
  const submitted = transitionCustomProviderForm(renamed, { type: "submitted" })
  expect(submitted.state.status).toBe("saving")
  expect(submitted.effects).toMatchObject([
    {
      type: "save",
      id: "google",
      apiKey: undefined,
      draft: { envVar: "MY_GEMINI_KEY" },
    },
  ])

  const emptyLoaded = replay(
    [
      { type: "edit.loading" },
      { type: "edit.loaded", attempt: 1, list: undefined },
      { type: "field.changed", field: "envVar", value: "MY_GEMINI_KEY" },
    ],
    initial,
  )

  expect(transitionCustomProviderForm(emptyLoaded, { type: "submitted" }).effects).toMatchObject([
    { type: "save", id: "google", apiKey: undefined, draft: { envVar: "MY_GEMINI_KEY" } },
  ])
})

test("google preset API key form enables official/custom endpoint choice only for Google key connections", () => {
  const google = createCustomProviderFormState({ mode: "add", providerID: "google", presetName: "Google" })
  expect(google.googleEndpointChoice).toBe(true)
  expect(google.draft.endpointMode).toBe("official")
  expect(effectiveGoogleBaseURL(google.draft)).toBe(GOOGLE_OFFICIAL_BASE_URL)

  const googleAddConnection = createCustomProviderFormState({
    mode: "add",
    providerID: "google",
    presetName: "Google",
    connectionOnly: true,
  })

  expect(googleAddConnection.googleEndpointChoice).toBe(true)

  const googleEditAccount = createCustomProviderFormState({
    mode: "edit",
    providerID: "google",
    presetName: "Google",
    accountEdit: true,
  })

  expect(googleEditAccount.googleEndpointChoice).toBe(true)

  expect(
    createCustomProviderFormState({ mode: "add", providerID: "openai", presetName: "OpenAI" }).googleEndpointChoice,
  ).toBe(false)
  expect(
    createCustomProviderFormState({ mode: "add", providerID: "google", presetName: "Google", envMode: true })
      .googleEndpointChoice,
  ).toBe(false)
  expect(
    createCustomProviderFormState({
      mode: "edit",
      providerID: "google",
      presetName: "Google",
      accountEdit: true,
      subscription: true,
    }).googleEndpointChoice,
  ).toBe(false)
  expect(createCustomProviderFormState({ mode: "add", providerID: "google" }).googleEndpointChoice).toBe(false)
})

test("google endpoint mode validates custom URLs, ignores stale invalid URLs on official, and resets verification", () => {
  const initial = replay(
    [
      { type: "field.changed", field: "apiKey", value: "AIza-test" },
      { type: "model.changed", index: 0, field: "id", value: "gemini-2.5-pro" },
    ],
    createCustomProviderFormState({ mode: "add", providerID: "google", presetName: "Google" }),
  )

  const customEmpty = transitionCustomProviderForm(initial, { type: "endpoint.changed", mode: "custom" }).state
  expect(customEmpty.draft.endpointMode).toBe("custom")
  expect(
    customProviderFormView(transitionCustomProviderForm(customEmpty, { type: "submitted" }).state).errors.baseURL,
  ).toBe("settings.providerModels.urlRequired")

  const customInvalid = replay([{ type: "field.changed", field: "baseURL", value: "not-a-url" }], customEmpty)
  expect(
    customProviderFormView(transitionCustomProviderForm(customInvalid, { type: "submitted" }).state).errors.baseURL,
  ).toBe("settings.providers.custom.error.urlInvalid")

  const backToOfficial = transitionCustomProviderForm(customInvalid, {
    type: "endpoint.changed",
    mode: "official",
  }).state

  expect(backToOfficial.draft.endpointMode).toBe("official")
  expect(effectiveGoogleBaseURL(backToOfficial.draft)).toBe(GOOGLE_OFFICIAL_BASE_URL)
  expect(transitionCustomProviderForm(backToOfficial, { type: "submitted" }).state.status).toBe("saving")

  const customValid = replay(
    [
      { type: "endpoint.changed", mode: "custom" },
      { type: "field.changed", field: "baseURL", value: "https://proxy.example/v1beta" },
    ],
    backToOfficial,
  )

  expect(effectiveGoogleBaseURL(customValid.draft)).toBe("https://proxy.example/v1beta")
  expect(transitionCustomProviderForm(customValid, { type: "submitted" }).state.status).toBe("saving")
})

test("google account edit hydrates endpoint mode and requires a new API key when changing the endpoint", () => {
  const initial = createCustomProviderFormState({
    mode: "edit",
    providerID: "google",
    presetName: "Work Gemini",
    accountEdit: true,
  })

  const loading = transitionCustomProviderForm(initial, { type: "edit.loading" }).state

  const loadedEmpty = transitionCustomProviderForm(loading, {
    type: "edit.loaded",
    attempt: loading.attempt,
    credentialID: "cred-1",
    list: { "gemini-2.5-pro": { visible: true } },
    baseURL: "",
  }).state

  expect(loadedEmpty.draft.endpointMode).toBe("official")
  expect(loadedEmpty.draft.baseURL).toBe("")
  expect(isGoogleEndpointUnchanged(loadedEmpty.draft, loadedEmpty.savedBaseURL)).toBe(true)
  expect(customProviderAccountConfigChanged(loadedEmpty)).toBe(false)

  const loadedOfficial = transitionCustomProviderForm(loading, {
    type: "edit.loaded",
    attempt: loading.attempt,
    credentialID: "cred-1",
    list: { "gemini-2.5-pro": { visible: true } },
    baseURL: `${GOOGLE_OFFICIAL_BASE_URL}/`,
  }).state

  expect(loadedOfficial.draft.endpointMode).toBe("official")
  expect(loadedOfficial.draft.baseURL).toBe("")
  expect(customProviderAccountConfigChanged(loadedOfficial)).toBe(false)

  const loadedCustom = transitionCustomProviderForm(loading, {
    type: "edit.loaded",
    attempt: loading.attempt,
    credentialID: "cred-1",
    list: { "gemini-2.5-pro": { visible: true } },
    baseURL: "https://proxy.example/v1beta",
  }).state

  expect(loadedCustom.draft.endpointMode).toBe("custom")
  expect(loadedCustom.draft.baseURL).toBe("https://proxy.example/v1beta")
  expect(customProviderAccountConfigChanged(loadedCustom)).toBe(false)

  const changedToOfficial = transitionCustomProviderForm(loadedCustom, {
    type: "endpoint.changed",
    mode: "official",
  }).state

  expect(customProviderAccountConfigChanged(changedToOfficial)).toBe(true)
  const rejected = transitionCustomProviderForm(changedToOfficial, { type: "submitted" })
  expect(rejected.effects).toEqual([])
  expect(customProviderFormView(rejected.state).errors.apiKey).toBe("settings.providers.custom.error.keyRequired")

  const withKey = replay([{ type: "field.changed", field: "apiKey", value: "AIza-new" }], changedToOfficial)
  const accepted = transitionCustomProviderForm(withKey, { type: "submitted" })
  expect(accepted.state.status).toBe("saving")
  expect(accepted.effects[0]).toMatchObject({
    type: "save",
    apiKey: "AIza-new",
  })
})

test("google account retains its endpoint controls when only a saved URL is configured", () => {
  const state = createCustomProviderFormState({
    mode: "edit",
    providerID: "google",
    presetName: "Google",
    accountEdit: true,
    definition: { settings: { baseURL: "https://proxy.example/v1beta" } },
  })

  expect(state.preset).toBe(true)
  expect(state.googleEndpointChoice).toBe(true)
  expect(state.draft.endpointMode).toBe("custom")
  expect(state.draft.protocol).toBe("google")
  expect(customProviderEditedEntry(state.draft, state.original, {}).package).toBe("@ai-sdk/google")

  const reopened = createCustomProviderFormState({
    mode: "edit",
    providerID: "google",
    presetName: "Google",
    accountEdit: true,
    definition: { package: "@ai-sdk/google", settings: { baseURL: "https://proxy.example/v1beta" } },
  })

  expect(reopened.googleEndpointChoice).toBe(true)
  expect(reopened.draft.endpointMode).toBe("custom")
})

test("account protocol changes save the provider package and require a key only for an endpoint change", () => {
  const definition = { name: "Local", package: "@ai-sdk/anthropic", settings: { baseURL: "http://127.0.0.1:8788" }, models: { claude: { name: "Claude", limit: { context: 100000 } } } }
  const initial = createCustomProviderFormState({ mode: "edit", providerID: "local", definition, accountEdit: true })
  const loading = transitionCustomProviderForm(initial, { type: "edit.loading" }).state
  const loaded = transitionCustomProviderForm(loading, { type: "edit.loaded", attempt: loading.attempt, credentialID: "cred", list: { claude: { visible: true } }, baseURL: "http://127.0.0.1:8788", models: definition.models }).state
  const changed = transitionCustomProviderForm(loaded, { type: "protocol.changed", protocol: "openai" }).state
  expect(customProviderAccountConfigChanged(changed)).toBe(true)
  expect(transitionCustomProviderForm(changed, { type: "submitted" }).effects[0]).toMatchObject({ type: "save", draft: { package: "@ai-sdk/openai-compatible" } })
  const moved = transitionCustomProviderForm(changed, { type: "field.changed", field: "baseURL", value: "http://127.0.0.1:8788/v1" }).state
  expect(customProviderFormView(transitionCustomProviderForm(moved, { type: "submitted" }).state).errors.apiKey).toBe("settings.providers.custom.error.keyRequired")
  const keyed = transitionCustomProviderForm(moved, { type: "field.changed", field: "apiKey", value: "fake" }).state
  expect(transitionCustomProviderForm(keyed, { type: "submitted" }).effects[0]).toMatchObject({ type: "save", apiKey: "fake" })
  const entry = customProviderEditedEntry(changed.draft, definition, { claude: { visible: true } })
  expect(entry.package).toBe("@ai-sdk/openai-compatible")
  expect(entry.models?.claude?.limit?.context).toBe(100000)
})
