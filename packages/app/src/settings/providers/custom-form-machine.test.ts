import { expect, test } from "bun:test"
import {
  createCustomProviderFormState,
  customProviderEntry,
  customProviderFetchReady,
  customProviderFormView,
  customProviderPreparedEntry,
  customProviderModelRowErrors,
  transitionCustomProviderForm,
  type CustomProviderFormEvent,
  type CustomProviderFormState,
} from "./custom-form-machine"

const error = new Error("offline")

function replay(events: CustomProviderFormEvent[], state = createCustomProviderFormState({ mode: "add" })) {
  return events.reduce<CustomProviderFormState>(
    (current, event) => transitionCustomProviderForm(current, event).state,
    state,
  )
}

// A draft that passes validation: a name, a saved key, one model and a request URL. A full form starts with one row.
const ready = replay([
  { type: "field.changed", field: "name", value: "Acme" },
  { type: "model.changed", index: 0, field: "id", value: "acme-large" },
  { type: "field.changed", field: "baseURL", value: "https://acme.test/v1" },
  { type: "field.changed", field: "apiKey", value: " sk-secret " },
])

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
        models: [{ id: "studio:lite" }, { id: "studio-pro", name: "Studio Pro", context: 200000 }],
      },
    ],
    typed,
  )

  expect(customProviderFormView(opened).fetch?.status).toBe("ready")

  const selected = replay(
    [
      { type: "models.fetch.toggled", id: "studio:lite" },
      { type: "models.fetch.toggled", id: "studio-pro" },
    ],
    opened,
  )

  expect(customProviderFormView(selected).fetch).toMatchObject({ selected: ["studio:lite", "studio-pro"] })

  const applied = replay([{ type: "models.fetch.applied" }], selected)

  expect(applied.draft.models.map((row) => row.id)).toEqual(["studio:lite", "studio-pro"])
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

  const edit = createCustomProviderFormState({ mode: "edit", providerID: "acme", definition: original })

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

test("a failed config write returns to the form; a failed key keeps the saved provider and reports the key", () => {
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

  expect(key.state.status).toBe("saved")
  expect(key.effects).toEqual([
    { type: "saved", id: "acme" },
    { type: "catalog.refresh" },
    { type: "toast.key-failed", error },
  ])

  const saved = transitionCustomProviderForm(submitted, { type: "save.succeeded", attempt: 1 })

  expect(saved.state.status).toBe("saved")
  expect(saved.effects).toEqual([{ type: "saved", id: "acme" }, { type: "catalog.refresh" }])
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
