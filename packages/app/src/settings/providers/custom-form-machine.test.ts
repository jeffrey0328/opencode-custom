import { expect, test } from "bun:test"
import {
  createCustomProviderFormState,
  customProviderEntry,
  customProviderFormView,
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

// A draft that passes validation: a name, one model and a request URL.
const ready = replay([
  { type: "field.changed", field: "name", value: "Acme" },
  { type: "model.added" },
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

test("an edit keeps the id it started from", () => {
  const edit = createCustomProviderFormState({ mode: "edit", providerID: "acme", definition: { name: "Acme" } })

  expect(transitionCustomProviderForm(edit, { type: "field.changed", field: "id", value: "other" })).toEqual({
    state: edit,
    effects: [],
  })
})

test("a submit with problems stays editable and starts nothing", () => {
  const empty = transitionCustomProviderForm(createCustomProviderFormState({ mode: "add" }), { type: "submitted" })

  expect(empty.effects).toEqual([])
  expect(empty.state.status).toBe("editing")
  expect(customProviderFormView(empty.state).errors).toEqual({
    name: "settings.providers.custom.error.nameRequired",
    id: "settings.providers.custom.error.idRequired",
  })

  const row = replay([{ type: "field.changed", field: "name", value: "Acme" }, { type: "model.added" }])
  const blank = transitionCustomProviderForm(row, { type: "submitted" })

  expect(blank.effects).toEqual([])
  expect(customProviderFormView(blank.state).errors).toEqual({
    models: "settings.providers.custom.error.modelRequired",
  })

  const duplicated = replay(
    [
      { type: "model.changed", index: 0, field: "id", value: "acme-large" },
      { type: "model.added" },
      { type: "model.changed", index: 1, field: "id", value: "acme-large" },
    ],
    row,
  )

  expect(customProviderFormView(transitionCustomProviderForm(duplicated, { type: "submitted" }).state).errors).toEqual({
    models: "settings.providers.custom.error.modelDuplicate",
  })

  const invalid = replay([{ type: "field.changed", field: "baseURL", value: "acme.test" }], ready)

  expect(customProviderFormView(transitionCustomProviderForm(invalid, { type: "submitted" }).state).errors).toEqual({
    baseURL: "settings.providers.custom.error.urlInvalid",
  })
})

test("compact add requires a URL and model IDs and saves comma-separated IDs", () => {
  const start = createCustomProviderFormState({ mode: "add", compact: true })
  const empty = transitionCustomProviderForm(start, { type: "submitted" })

  expect(customProviderFormView(empty.state).errors).toMatchObject({
    baseURL: "settings.providerModels.urlRequired",
    models: "settings.providerModels.modelsRequired",
  })

  const draft = replay(
    [
      { type: "field.changed", field: "name", value: "Acme" },
      { type: "field.changed", field: "baseURL", value: "https://acme.test/v1" },
      { type: "models.changed", value: "large, small" },
    ],
    start,
  )

  const saved = transitionCustomProviderForm(draft, { type: "submitted" })

  expect(saved.effects).toMatchObject([{ type: "save", entry: { models: { large: {}, small: {} } } }])
})

test("a submit claims the save at once, and a second submit while it runs starts nothing", () => {
  const submitted = transitionCustomProviderForm(ready, { type: "submitted" })

  expect(submitted.state.status).toBe("saving")
  expect(submitted.effects).toEqual([
    {
      type: "save",
      attempt: 1,
      id: "acme",
      entry: {
        name: "Acme",
        package: "@ai-sdk/openai-compatible",
        settings: { baseURL: "https://acme.test/v1" },
        models: { "acme-large": {} },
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
    models: { "acme-large": { name: "Acme XL", limit: { context: 1000 } } },
  })
})
