import { expect, test } from "@playwright/test"
import { provider, SERVER } from "../utils/app"
import { APP_READY_TIMEOUT } from "../utils/waits"
import { mockWorkspace } from "../utils/workspace"

test("manages an entirely free provider before and after hiding every model", async ({ page }) => {
  await mockWorkspace(page, {
    name: "FreeProvider",
    provider: provider({
      id: "free-one",
      name: "Free One",
      cost: { input: 0, output: 0 },
      experimental: { listed: true },
    }),
    configEntries: [
      {
        type: "document",
        path: "/home/test/.blackbean/opencode.jsonc",
        info: { experimental: { model_list: { opencode: { "free-one": { visible: true } } } } },
      },
      { type: "directory", path: "/home/test/.blackbean", experimental: { global: true } },
    ],
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable({ timeout: APP_READY_TIMEOUT })
  await page.keyboard.press("Control+,")
  const settings = page.getByTestId("settings-screen")

  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()
  await settings.getByRole("button", { name: /OpenCode/ }).click()
  const visible = settings.getByRole("switch", { name: "Free One", exact: true })

  await expect(visible).toBeChecked()
  await visible.focus()
  await page.keyboard.press("Space")
  await expect(settings.getByRole("switch", { name: "free-one", exact: true })).not.toBeChecked()
  await settings.getByRole("button", { name: "All providers", exact: true }).click()
  await settings.getByRole("button", { name: /OpenCode/ }).click()
  const hidden = settings.getByRole("switch", { name: "free-one", exact: true })

  await hidden.focus()
  await page.keyboard.press("Space")
  await expect(settings.getByRole("switch", { name: "Free One", exact: true })).toBeChecked()
  await settings.getByRole("button", { name: "All providers", exact: true }).click()
  await settings.getByRole("button", { name: /OpenCode/ }).click()
  await expect(settings.getByRole("switch", { name: "Free One", exact: true })).toBeChecked()
})

test("keeps the provider empty state when OpenCode has no models or connection", async ({ page }) => {
  await mockWorkspace(page, {
    name: "EmptyFreeProvider",
    provider: { all: [{ id: "opencode", name: "OpenCode", models: {} }], connected: ["opencode"], default: {} },
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable({ timeout: APP_READY_TIMEOUT })
  await page.keyboard.press("Control+,")
  const settings = page.getByTestId("settings-screen")

  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()
  await expect(settings.getByText("No connected providers", { exact: true })).toBeVisible()
  await expect(settings.getByRole("button", { name: /OpenCode/ })).toHaveCount(0)
})

test("provider models are managed by source and a custom provider is added inside settings", async ({ page }) => {
  const errors: string[] = []
  const verified: unknown[] = []

  const provider = {
    all: [
      {
        id: "alpha",
        name: "Alpha",
        models: { shared: { id: "shared", name: "Shared" }, other: { id: "other", name: "Other" } },
      },
      { id: "beta", name: "Beta", models: { shared: { id: "shared", name: "Shared" } } },
    ],
    connected: ["alpha", "beta"],
    default: {},
  }

  page.on("pageerror", (error) => errors.push(error.message))
  await mockWorkspace(page, {
    name: "Providers",
    provider,
    modelSuggestions: [{ id: "acme-large", context: 128000, input: ["text"] }],
    onModelVerify: (input) => {
      verified.push(input)

      return "ok"
    },
    configEntries: [
      { type: "document", path: "/home/test/.config/opencode/opencode.jsonc", info: { providers: {} } },
      { type: "directory", path: "/home/test/.config/opencode" },
    ],
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable({ timeout: APP_READY_TIMEOUT })
  await page.keyboard.press("Control+,")
  const settings = page.getByTestId("settings-screen")
  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()
  await settings.getByRole("button", { name: /Alpha/ }).click()

  const visibility = page.waitForRequest(
    (request) => request.method() === "PATCH" && new URL(request.url()).pathname === "/api/experimental/config",
  )

  await settings.getByRole("switch", { name: "Shared" }).focus()
  await page.keyboard.press("Space")

  expect((await visibility).postDataJSON()).toMatchObject({
    experimental: { model_list: { alpha: { shared: { visible: false } } } },
  })
  await expect(settings.getByRole("switch", { name: "Shared" })).not.toBeChecked()
  expect(errors).toEqual([])
  await settings.getByRole("button", { name: "All providers" }).click()
  await settings.getByRole("button", { name: /Beta/ }).click()
  await expect(settings.getByRole("switch", { name: "Shared" })).toBeChecked()
  await settings.getByRole("button", { name: "All providers" }).click()
  await settings.getByRole("button", { name: "Add provider", exact: true }).click()
  await settings.getByRole("button", { name: "Custom", exact: true }).click()
  expect(errors).toEqual([])
  // The complete form: a name, a protocol, the request URL, an API key, and one editable row per model.
  await expect(settings.getByLabel("Provider ID", { exact: true })).toHaveCount(0)
  await expect(settings.getByRole("group", { name: "Protocol type", exact: true })).toBeVisible()
  await expect(settings.getByText("OpenAI Chat Completions", { exact: true })).toBeVisible()
  await settings.getByRole("button", { name: "Add", exact: true }).click()
  await expect(settings.getByText("Enter an API URL.", { exact: true })).toBeVisible()
  await expect(settings.getByText("Enter an API key.", { exact: true })).toBeVisible()
  await expect(settings.getByText("Enter a display name.", { exact: true })).toBeVisible()
  await settings.getByLabel("Name", { exact: true }).fill("Acme")
  await settings.getByLabel("Request URL", { exact: true }).fill("https://acme.test/v1")
  await settings.getByLabel("API key", { exact: true }).fill("sk-acme")
  await settings.getByLabel("Model ID", { exact: true }).fill("acme-large")
  await settings.getByLabel("Display name (optional)", { exact: true }).fill("Acme Large")
  await expect(settings.getByText("Input modalities", { exact: true })).toHaveCount(0)
  expect(errors).toEqual([])

  const saved = page.waitForRequest(
    (request) => request.method() === "PATCH" && new URL(request.url()).pathname === "/api/experimental/config",
  )

  await settings.getByRole("button", { name: "Add", exact: true }).click()
  await expect
    .poll(() => verified)
    .toEqual([
      expect.objectContaining({
        providerID: "acme",
        id: "acme-large",
        baseURL: "https://acme.test/v1",
        apiKey: "sk-acme",
      }),
    ])
  expect((await saved).postDataJSON()).toEqual({
    experimental: { model_list: { acme: { "acme-large": { visible: true } } } },
    providers: {
      acme: {
        name: "Acme",
        package: "@ai-sdk/openai-compatible",
        settings: { baseURL: "https://acme.test/v1" },
        models: {
          "acme-large": {
            name: "Acme Large",
            limit: { context: 128000 },
            capabilities: { input: ["text"] },
          },
        },
      },
    },
  })
  // Saving opens the new provider's detail page, with its protocol, URL, and model connection.
  await expect(settings.getByRole("heading", { name: "Acme", exact: true })).toBeVisible()
  await expect(settings.getByRole("button", { name: "Add provider", exact: true })).toHaveCount(0)
  await expect(settings.getByText("OpenAI Chat Completions", { exact: true })).toBeVisible()
  await expect(settings.getByText("https://acme.test/v1", { exact: true })).toBeVisible()
  await expect(settings.locator(".settings-provider-name").filter({ hasText: "Acme Large" })).toBeVisible()
  await expect(settings.getByRole("switch", { name: "Acme Large", exact: true })).toBeChecked()
  expect(errors).toEqual([])
})

test("fetching custom models only lists them and failed verification preserves the selection for retry", async ({
  page,
}) => {
  const discoveries: unknown[] = []
  const verified: { id: string }[] = []
  const updates: unknown[] = []
  const connections: unknown[] = []
  const retry = { value: false }

  await mockWorkspace(page, {
    name: "CustomModelVerification",
    configEntries: [
      { type: "document", path: "/home/test/.config/opencode/opencode.jsonc", info: { providers: {} } },
      { type: "directory", path: "/home/test/.config/opencode" },
    ],
    modelDiscovery: [{ id: "one" }, { id: "two" }, { id: "unselected" }],
    onModelDiscover: (input) => discoveries.push(input),
    onModelVerify: (input) => {
      verified.push(input)

      return input.id === "two" && !retry.value ? "permission" : "ok"
    },
    onConfigUpdate: (providers) => {
      if (Object.hasOwn(providers, "acme")) updates.push(providers)
    },
    onConnectKey: (input) => {
      connections.push(input)
    },
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable({ timeout: APP_READY_TIMEOUT })
  await page.keyboard.press("Control+,")
  const settings = page.getByTestId("settings-screen")
  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()
  await settings.getByRole("button", { name: "Add provider", exact: true }).click()
  await settings.getByRole("button", { name: "Custom", exact: true }).click()
  await settings.getByLabel("Name", { exact: true }).fill("Acme")
  await settings.getByLabel("Request URL", { exact: true }).fill("https://acme.test/v1")
  await settings.getByLabel("API key", { exact: true }).fill("sk-acme")
  await settings.getByLabel("Model ID", { exact: true }).fill("one")
  await settings.getByRole("button", { name: "Fetch models", exact: true }).click()
  const fetched = settings.getByRole("region", { name: "Fetched models" })
  await expect(fetched.getByRole("checkbox", { name: "unselected" })).toBeVisible()
  expect(discoveries).toEqual([
    expect.objectContaining({ providerID: "acme", baseURL: "https://acme.test/v1", apiKey: "sk-acme" }),
  ])
  expect(verified).toEqual([])
  await expect(fetched.getByRole("checkbox", { name: /one/ })).toBeChecked()
  await expect(fetched.getByRole("checkbox", { name: /one/ })).toBeDisabled()
  await fetched.getByRole("checkbox", { name: "two", exact: true }).check()
  await fetched.getByRole("button", { name: "Add selected", exact: true }).click()
  await settings.getByRole("button", { name: "Fetch models", exact: true }).click()
  await expect(fetched.getByRole("checkbox", { name: /two/ })).toBeChecked()
  await expect(fetched.getByRole("checkbox", { name: /two/ })).toBeDisabled()
  await expect(fetched.getByRole("checkbox", { name: /one/ })).toBeChecked()
  await expect(fetched.getByRole("checkbox", { name: /unselected/ })).not.toBeChecked()
  await expect(fetched.getByRole("button", { name: "Add selected", exact: true })).toBeDisabled()
  await fetched.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(settings.getByLabel("Model ID", { exact: true })).toHaveCount(2)
  expect(verified).toEqual([])
  await settings.getByRole("button", { name: "Add", exact: true }).click()
  await expect(settings.getByText("This connection does not have permission to use this model.")).toBeVisible()
  await expect.poll(() => updates).toHaveLength(1)
  expect(verified.map((item) => item.id).sort()).toEqual(["one", "two"])
  expect(updates[0]).toMatchObject({ acme: { models: { one: expect.anything() } } })
  expect(updates[0]).not.toHaveProperty("acme.models.two")
  await expect(settings.getByLabel("API key", { exact: true })).toHaveValue("sk-acme")
  await expect(settings.getByLabel("Model ID", { exact: true })).toHaveCount(2)
  await expect(settings.getByLabel("Model ID", { exact: true }).nth(0)).toHaveValue("one")
  await expect(settings.getByLabel("Model ID", { exact: true }).nth(1)).toHaveValue("two")
  retry.value = true
  await settings.getByRole("button", { name: "Add", exact: true }).click()
  await expect(settings.getByRole("heading", { name: "Acme", exact: true })).toBeVisible()
  expect(updates).toHaveLength(2)
  expect(updates[1]).toMatchObject({ acme: { models: { one: expect.anything(), two: expect.anything() } } })
  expect(verified.map((item) => item.id).slice(2)).toEqual(["two"])
  expect(connections).toHaveLength(1)
  expect(verified.some((item) => item.id === "unselected")).toBe(false)
})

test("a failed model list fetch still permits a manually entered model", async ({ page }) => {
  const verified: { id: string }[] = []
  await mockWorkspace(page, {
    name: "ManualModelAfterFetchFailure",
    configEntries: [
      { type: "document", path: "/home/test/.config/opencode/opencode.jsonc", info: { providers: {} } },
      { type: "directory", path: "/home/test/.config/opencode" },
    ],
    onModelVerify: (input) => {
      verified.push(input)

      return "ok"
    },
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable({ timeout: APP_READY_TIMEOUT })
  await page.keyboard.press("Control+,")
  const settings = page.getByTestId("settings-screen")
  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()
  await settings.getByRole("button", { name: "Add provider", exact: true }).click()
  await settings.getByRole("button", { name: "Custom", exact: true }).click()
  await settings.getByLabel("Name", { exact: true }).fill("Acme")
  await settings.getByLabel("Request URL", { exact: true }).fill("https://acme.test/v1")
  await settings.getByLabel("API key", { exact: true }).fill("sk-acme")
  await settings.getByRole("button", { name: "Fetch models", exact: true }).click()
  await expect(settings.getByText("Could not fetch models. You can still add them manually.")).toBeVisible()
  expect(verified).toEqual([])
  await settings.getByLabel("Model ID", { exact: true }).fill("manual-model")
  await settings.getByRole("button", { name: "Add", exact: true }).click()
  await expect(settings.getByRole("heading", { name: "Acme", exact: true })).toBeVisible()
  expect(verified.map((item) => item.id)).toEqual(["manual-model"])
})

test("personal model parameter library saves an entry", async ({ page }) => {
  await mockWorkspace(page, {
    name: "PersonalModelParameters",
    configEntries: [{ type: "document", info: { experimental: { model_parameters: {} } } }],
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable({ timeout: APP_READY_TIMEOUT })
  await page.keyboard.press("Control+,")

  const settings = page.getByTestId("settings-screen")
  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()

  const library = settings
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Model parameter library" }) })

  await library.getByRole("button", { name: "Add model", exact: true }).click()
  await library.getByPlaceholder("Model ID", { exact: true }).fill("personal-model")
  await library.getByLabel("Max context", { exact: true }).fill("64000")

  const saved = page.waitForRequest(
    (request) => request.method() === "PATCH" && new URL(request.url()).pathname === "/api/experimental/config",
  )

  await library.getByRole("button", { name: "Save", exact: true }).click()

  expect((await saved).postDataJSON()).toMatchObject({
    experimental: { model_parameters: { "personal-model": { context: 64000 } } },
  })
  await expect(library.locator(".settings-provider-row").filter({ hasText: "personal-model" })).toContainText(
    "Max context 64000",
  )
})

test("provider detail shows the protocol, request URL and each model's context and thinking", async ({ page }) => {
  await mockWorkspace(page, {
    name: "ProviderDetail",
    provider: {
      all: [
        {
          id: "acme",
          name: "Acme",
          models: {
            "acme-large": {
              id: "acme-large",
              name: "Acme Large",
              limit: { context: 256000, output: 8192 },
              variants: { low: {}, medium: {}, xhigh: {}, max: {} },
            },
          },
        },
      ],
      connected: ["acme"],
      default: { providerID: "acme", modelID: "acme-large" },
    },
    configEntries: [
      {
        type: "document",
        path: "/home/test/.config/opencode/opencode.jsonc",
        info: {
          providers: {
            acme: {
              name: "Acme",
              package: "@ai-sdk/openai",
              settings: { baseURL: "https://acme.test/v1" },
            },
          },
        },
      },
      { type: "directory", path: "/home/test/.config/opencode" },
    ],
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable({ timeout: APP_READY_TIMEOUT })
  await page.keyboard.press("Control+,")
  const settings = page.getByTestId("settings-screen")
  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()
  await settings.getByRole("button", { name: /Acme/ }).click()

  // The service name is the heading and cannot be edited here.
  await expect(settings.getByRole("heading", { name: "Acme", exact: true })).toBeVisible()
  await expect(settings.getByText("OpenAI Responses", { exact: true })).toBeVisible()
  await expect(settings.getByText("https://acme.test/v1", { exact: true })).toBeVisible()
  await expect(
    settings.getByText("acme-large · Max context 256000 · Thinking: Low, Medium, Extra high, Max", { exact: true }),
  ).toBeVisible()
})

test("preset connection returns to settings and makes its model available in the composer", async ({ page }) => {
  const connected = { value: false }
  const attempts: unknown[] = []
  const verified: unknown[] = []
  const patches: unknown[] = []

  page.on("request", (request) => {
    if (request.method() === "PATCH" && new URL(request.url()).pathname === "/api/experimental/config")
      patches.push(request.postDataJSON())
  })
  await mockWorkspace(page, {
    name: "Presets",
    provider: () => ({
      all: connected.value
        ? [{ id: "openrouter", name: "OpenRouter", models: { example: { id: "example", name: "Example Model" } } }]
        : [],
      connected: connected.value ? ["openrouter"] : [],
      default: {},
    }),
    integrations: () => [
      {
        id: "openrouter",
        name: "OpenRouter",
        methods: [{ type: "key", label: "API key" }],
        connections: connected.value
          ? [{ type: "credential", id: "cred_example", label: "API key", method: "key" }]
          : [],
      },
    ],
    onConnectKey: (input) => {
      attempts.push(input)
      connected.value = true
    },
    onModelVerify: (input) => {
      verified.push(input)

      return "ok"
    },
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable({ timeout: APP_READY_TIMEOUT })
  await page.keyboard.press("Control+,")
  const settings = page.getByTestId("settings-screen")
  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()
  await settings.getByRole("button", { name: "Add provider", exact: true }).click()
  // The full preset list is shown without a Show more step.
  await expect(settings.getByRole("button", { name: "Show more providers" })).toHaveCount(0)
  await expect(settings.getByText("OpenRouter", { exact: true })).toBeVisible()
  await settings
    .locator(".settings-provider-row", { hasText: "OpenRouter" })
    .getByRole("button", { name: "Add", exact: true })
    .click()
  // The preset opens its connection form inline on the Add provider page.
  await expect(settings.getByLabel("Display name", { exact: true })).toHaveCount(0)
  await expect(settings.getByLabel("Name", { exact: true })).toHaveValue("OpenRouter")
  await settings.getByLabel("Name", { exact: true }).fill("My Router")
  await settings.getByLabel("API key", { exact: true }).fill("example-test-key")
  await settings.getByLabel("Model ID", { exact: true }).fill("example")
  await settings.getByRole("button", { name: "Add", exact: true }).click()
  await expect
    .poll(() => verified)
    .toEqual([expect.objectContaining({ providerID: "openrouter", id: "example", apiKey: "example-test-key" })])
  await expect
    .poll(() => attempts)
    .toEqual([
      {
        integrationID: "openrouter",
        body: { key: "example-test-key" },
      },
    ])
  await expect(settings.getByRole("heading", { name: "My Router", exact: true })).toBeVisible()
  expect(patches).toHaveLength(1)
  expect(patches[0]).toMatchObject({
    experimental: { model_list: { openrouter: { example: { visible: true, parameters: {} } } } },
  })
  expect(patches[0]).not.toHaveProperty("providers")
  await expect(settings.getByRole("switch", { name: "Example Model", exact: true })).toBeChecked()
  await page.keyboard.press("Escape")
  await expect(page.locator('[data-action="composer-model"]')).toContainText("Example Model")
})

test("hiding the selected model moves the composer to another visible provider", async ({ page }) => {
  await mockWorkspace(page, {
    name: "Fallback",
    provider: {
      all: [
        { id: "alpha", name: "Alpha", models: { shared: { id: "shared", name: "Shared" } } },
        { id: "beta", name: "Beta", models: { shared: { id: "shared", name: "Shared" } } },
      ],
      connected: ["alpha", "beta"],
      default: { providerID: "alpha", modelID: "shared" },
    },
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  const model = page.locator('[data-action="composer-model"]')
  await expect(model).toContainText("Alpha")
  await page.keyboard.press("Control+,")
  const settings = page.getByTestId("settings-screen")
  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()
  await settings.getByRole("button", { name: /Alpha/ }).click()
  await settings.getByRole("switch", { name: "Shared" }).focus()
  await page.keyboard.press("Space")
  await expect(settings.getByRole("switch", { name: "Shared" })).not.toBeChecked()
  await page.keyboard.press("Escape")
  await expect(model).toContainText("Beta")
  // The picker offers only the still-visible provider.
  await model.click()
  const picker = page.getByRole("dialog", { name: "Select model", exact: true })
  await expect(picker.getByRole("option", { name: /Beta.*1 model/ })).toBeVisible()
  await expect(picker.getByRole("option", { name: /Alpha/ })).toHaveCount(0)
  await page.keyboard.press("Escape")
  await page.keyboard.press("Control+,")
  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()
  await settings.getByRole("button", { name: /Beta/ }).click()
  await settings.getByRole("switch", { name: "Shared" }).focus()
  await page.keyboard.press("Space")
  await expect(settings.getByRole("switch", { name: "Shared" })).not.toBeChecked()
  await page.keyboard.press("Escape")
  await expect(model).toContainText("Select model")
  await model.click()
  await expect(picker.getByText("No model results", { exact: true })).toBeVisible()
  await expect(picker.getByRole("button", { name: "Add provider", exact: true })).toBeVisible()
})

test("desktop model connections: opens provider connection and returns after cancel", async ({ page }) => {
  await mockWorkspace(page, {
    name: "ModelProvider",
    provider: {
      all: [{ id: "openai", name: "OpenAI", models: { example: { id: "example", name: "Example Model" } } }],
      connected: ["openai"],
      default: { providerID: "openai", modelID: "example" },
    },
    integrations: [{ id: "openai", name: "OpenAI", methods: [{ type: "key", label: "API key" }], connections: [] }],
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  const editor = page.locator('[data-component="composer-editor"]')
  await editor.fill("Keep this draft")
  await page.locator('[data-action="composer-model"]').click()
  const picker = page.getByRole("dialog", { name: "Select model", exact: true })
  await picker.getByRole("button", { name: "Add provider", exact: true }).click()
  const add = page.getByRole("dialog", { name: "Add provider", exact: true })
  await expect(add).toBeVisible()
  await expect(add.getByText("OpenAI", { exact: true })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(add).toBeHidden()
  await expect(picker.getByRole("combobox", { name: "Search models", exact: true })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(editor).toHaveText("Keep this draft")
})

test("desktop model connections: cancelling a custom provider returns to the picker", async ({ page }) => {
  await mockWorkspace(page, {
    name: "ModelCustomCancel",
    provider: {
      all: [{ id: "openai", name: "OpenAI", models: { example: { id: "example", name: "Example Model" } } }],
      connected: ["openai"],
      default: { providerID: "openai", modelID: "example" },
    },
    integrations: [{ id: "openai", name: "OpenAI", methods: [{ type: "key", label: "API key" }], connections: [] }],
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  const editor = page.locator('[data-component="composer-editor"]')
  await editor.fill("Keep this draft")
  await page.locator('[data-action="composer-model"]').click()
  const picker = page.getByRole("dialog", { name: "Select model", exact: true })
  const search = picker.getByRole("combobox", { name: "Search models", exact: true })
  await search.fill("Example")
  await picker.getByRole("button", { name: "Add provider", exact: true }).click()
  const add = page.getByRole("dialog", { name: "Add provider", exact: true })
  await add.getByRole("button", { name: "Custom", exact: true }).click()
  await add.getByLabel("Name", { exact: true }).fill("Acme")
  await add.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(add).toBeHidden()
  await expect(editor).toHaveText("Keep this draft")
  await expect(picker).toBeVisible()
  await expect(search).toHaveValue("Example")
  await expect(picker.getByRole("option", { name: /Example Model/ })).toBeVisible()
})

test("desktop model connections: saving a custom provider returns to the picker", async ({ page }) => {
  await mockWorkspace(page, {
    name: "ModelCustomSave",
    modelSuggestions: [{ id: "acme-large", context: 128000 }],
    provider: {
      all: [{ id: "openai", name: "OpenAI", models: { example: { id: "example", name: "Example Model" } } }],
      connected: ["openai"],
      default: { providerID: "openai", modelID: "example" },
    },
    integrations: [{ id: "openai", name: "OpenAI", methods: [{ type: "key", label: "API key" }], connections: [] }],
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  const editor = page.locator('[data-component="composer-editor"]')
  await editor.fill("Keep this draft")
  await page.locator('[data-action="composer-model"]').click()
  const picker = page.getByRole("dialog", { name: "Select model", exact: true })
  const search = picker.getByRole("combobox", { name: "Search models", exact: true })
  await search.fill("Example")
  await picker.getByRole("button", { name: "Add provider", exact: true }).click()
  const add = page.getByRole("dialog", { name: "Add provider", exact: true })
  await add.getByRole("button", { name: "Custom", exact: true }).click()
  await add.getByLabel("Name", { exact: true }).fill("Acme")
  await add.getByLabel("Request URL", { exact: true }).fill("https://acme.test/v1")
  await add.getByLabel("API key", { exact: true }).fill("sk-acme")
  await add.getByLabel("Model ID", { exact: true }).fill("acme-large")

  const saved = page.waitForRequest(
    (request) => request.method() === "PATCH" && new URL(request.url()).pathname === "/api/experimental/config",
  )

  await add.getByRole("button", { name: "Add", exact: true }).click()
  await expect(add).toBeHidden()
  expect((await saved).postDataJSON()).toMatchObject({ providers: { acme: { name: "Acme" } } })
  await expect(editor).toHaveText("Keep this draft")
  await expect(picker).toBeVisible()
  await expect(search).toHaveValue("Example")
})

test("desktop model connections: adds a preset from the picker", async ({ page }) => {
  const connected = { value: false }
  const attempts: unknown[] = []
  await mockWorkspace(page, {
    name: "ModelPreset",
    provider: () => ({
      all: [
        { id: "alpha", name: "Alpha", models: { base: { id: "base", name: "Base Model" } } },
        ...(connected.value
          ? [{ id: "openrouter", name: "OpenRouter", models: { example: { id: "example", name: "Example Model" } } }]
          : []),
      ],
      connected: connected.value ? ["alpha", "openrouter"] : ["alpha"],
      default: { providerID: "alpha", modelID: "base" },
    }),
    integrations: () => [
      {
        id: "openrouter",
        name: "OpenRouter",
        methods: [{ type: "key", label: "API key" }],
        connections: connected.value
          ? [{ type: "credential", id: "cred_example", label: "Default", method: "key" }]
          : [],
      },
    ],
    onConnectKey: (input) => {
      attempts.push(input)
      connected.value = true
    },
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  const editor = page.locator('[data-component="composer-editor"]')
  await editor.fill("Keep this draft")
  await page.locator('[data-action="composer-model"]').click()
  const picker = page.getByRole("dialog", { name: "Select model", exact: true })
  const search = picker.getByRole("combobox", { name: "Search models", exact: true })
  await search.fill("Alpha")
  await picker.getByRole("button", { name: "Add provider", exact: true }).click()
  const add = page.getByRole("dialog", { name: "Add provider", exact: true })
  await add
    .locator(".settings-provider-row", { hasText: "OpenRouter" })
    .getByRole("button", { name: "Add", exact: true })
    .click()
  // The preset's API key form replaces the list in the same dialog.
  await expect(add).toBeVisible()
  await expect(page.getByRole("dialog", { name: "Connect OpenRouter", exact: true })).toHaveCount(0)
  await expect(add.getByLabel("Display name", { exact: true })).toHaveCount(0)
  await add.getByLabel("API key", { exact: true }).fill("example-test-key")
  await add.getByLabel("Model ID", { exact: true }).fill("example")
  await add.getByRole("button", { name: "Add", exact: true }).click()
  await expect
    .poll(() => attempts)
    .toEqual([
      {
        integrationID: "openrouter",
        body: { key: "example-test-key" },
      },
    ])
  // Finishing closes the add layer back to the picker, keeping its search, and selects the new connection's first model.
  await expect(add).toBeHidden()
  await expect(picker).toBeVisible()
  await expect(search).toHaveValue("Alpha")
  await page.keyboard.press("Escape")
  const selected = page.locator('[data-action="composer-model"]')
  await expect(selected).toContainText("OpenRouter")
  await expect(editor).toHaveText("Keep this draft")
  await selected.click()
  await picker.getByRole("button", { name: "Add provider", exact: true }).click()

  // The catalog read again lists the service that now has a connection.
  const preset = page
    .getByRole("dialog", { name: "Add provider", exact: true })
    .locator(".settings-provider-row", { hasText: "OpenRouter" })

  await expect(preset).toContainText("1 connection")
})

test("desktop model connections: switches the provider connection without losing the draft", async ({ page }) => {
  const labels = new Map([
    ["cred_work", "Work"],
    ["cred_personal", "Personal"],
  ])

  const state = { active: "cred_work" }
  const activated: string[] = []
  await mockWorkspace(page, {
    name: "ModelConnections",
    provider: {
      all: [{ id: "openai", name: "OpenAI", models: { example: { id: "example", name: "Example Model" } } }],
      connected: ["openai"],
      default: { providerID: "openai", modelID: "example" },
    },
    integrations: () => [
      {
        id: "openai",
        name: "OpenAI",
        methods: [{ type: "key", label: "API key" }],
        connections: [...labels]
          .map(([id, label]) => ({ type: "credential" as const, id, label, method: "key" as const }))
          .toSorted((a, b) => Number(b.id === state.active) - Number(a.id === state.active)),
      },
      {
        id: "hidden",
        name: "Hidden Provider",
        methods: [{ type: "key", label: "API key" }],
        connections: [{ type: "credential", id: "cred_hidden", label: "Hidden connection", method: "key" }],
      },
    ],
    onCredentialActivate: (id) => {
      activated.push(id)
      state.active = id
    },
    onCredentialUpdate: (id, body) => {
      if (body.label) labels.set(id, body.label)
    },
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  const editor = page.locator('[data-component="composer-editor"]')
  await editor.fill("Keep this draft")
  await page.locator('[data-action="composer-model"]').click()
  const picker = page.getByRole("dialog", { name: "Select model", exact: true })
  await expect(picker.getByRole("option", { name: /OpenAI.*Work.*1 model/ })).toBeVisible()
  await picker.getByRole("button", { name: "Manage added providers", exact: true }).click()
  const manage = page.getByRole("dialog", { name: "Manage added providers", exact: true })
  await manage.getByRole("button", { name: "Hidden Provider", exact: true }).click()
  await expect(manage.getByRole("radio", { name: "Hidden connection" })).toBeChecked()
  await page.keyboard.press("Escape")
  await manage.getByRole("button", { name: "OpenAI", exact: true }).click()
  await expect(manage.getByRole("radio", { name: "Work" })).toBeChecked()
  await manage.getByRole("radio", { name: "Personal" }).focus()
  await page.keyboard.press("Space")
  await expect.poll(() => activated).toEqual(["cred_personal"])
  await expect(manage.getByRole("radio", { name: "Personal" })).toBeChecked()
  await manage.getByRole("radio", { name: "Work" }).check()
  await expect.poll(() => activated).toEqual(["cred_personal", "cred_work"])
  await expect(manage.getByRole("radio", { name: "Work" })).toBeChecked()
  await page.keyboard.press("Escape")
  await expect(manage.getByRole("button", { name: "OpenAI", exact: true })).toBeVisible()
  await expect(manage.getByRole("button", { name: "OpenAI", exact: true })).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(picker).toBeVisible()
  await picker.getByRole("option", { name: /OpenAI.*1 model/ }).click()
  const accountMenu = picker.getByRole("button", { name: /OpenAI.*Work/ })
  await expect(accountMenu).toBeVisible()
  await accountMenu.click()
  await expect(page.getByRole("menuitemradio", { name: "Work", exact: true })).toBeChecked()
  await expect(page.getByRole("menuitemradio", { name: "Personal", exact: true })).not.toBeChecked()
  await page.getByRole("menuitemradio", { name: "Personal", exact: true }).click()
  await expect.poll(() => activated).toEqual(["cred_personal", "cred_work", "cred_personal"])
  const personalMenu = picker.getByRole("button", { name: /OpenAI.*Personal/ })
  await expect(personalMenu).toBeVisible()
  await personalMenu.click()
  await expect(page.getByRole("menuitemradio", { name: "Personal", exact: true })).toBeChecked()
  await expect(page.getByRole("menuitemradio", { name: "Work", exact: true })).not.toBeChecked()
  await page.keyboard.press("Escape")
  await expect(picker.getByRole("option", { name: /Example Model/ })).toHaveCount(1)
  await expect(editor).toHaveText("Keep this draft")
  await picker.getByRole("combobox", { name: "Search models" }).focus()
  await page.keyboard.press("Escape")
  await expect(picker.getByRole("option", { name: /OpenAI.*Personal.*1 model/ })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(picker).toBeHidden()
  await expect(editor).toHaveText("Keep this draft")
  await page.keyboard.press("Control+,")
  const settings = page.getByTestId("settings-screen")
  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()
  await settings.getByRole("button", { name: /OpenAI/ }).click()
  // The service name stays as the server lists it; the connection shown beside it is what a person names.
  await expect(settings.getByRole("heading", { name: "OpenAI", exact: true })).toBeVisible()
  await expect(settings.getByLabel("Display name", { exact: true })).toHaveCount(0)
  await settings.getByRole("button", { name: "Rename", exact: true }).click()
  await settings.getByLabel("Account name", { exact: true }).fill("Office AI")
  await settings.getByLabel("Account name", { exact: true }).press("Enter")
  await expect(settings.locator(".settings-provider-connection-value")).toHaveText("Office AI")
  await expect(settings.getByRole("heading", { name: "OpenAI", exact: true })).toBeVisible()
  await page.keyboard.press("Escape")
  const model = page.locator('[data-action="composer-model"]')
  await expect(model).toContainText("OpenAI")
  await expect(model).toContainText("Office AI")
  await model.click()
  const search = picker.getByRole("combobox", { name: "Search models", exact: true })
  await search.fill("Office AI")
  await expect(picker.getByRole("option", { name: /Example Model/ })).toBeVisible()
  await page.keyboard.press("Escape")
  await model.click()
  await expect(picker.getByRole("option", { name: /OpenAI.*Office AI.*1 model/ })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(editor).toHaveText("Keep this draft")
  await page.reload()
  const reloaded = page.locator('[data-action="composer-model"]')
  await expect(reloaded).toContainText("OpenAI", { timeout: APP_READY_TIMEOUT })
  await expect(reloaded).toContainText("Office AI")
})

test("provider settings list every preset the server reports and search narrows them", async ({ page }) => {
  await mockWorkspace(page, {
    name: "ProviderCatalog",
    provider: { all: [], connected: [], default: {} },
    integrations: [
      { id: "alpha", name: "Alpha AI", methods: [{ type: "key", label: "API key" }], connections: [] },
      {
        id: "beta",
        name: "Beta Cloud",
        methods: [
          { type: "key", label: "API key" },
          { type: "oauth", label: "Sign in" },
        ],
        connections: [],
      },
      { id: "gamma", name: "Gamma Labs", methods: [{ type: "key", label: "API key" }], connections: [] },
      { id: "oauth-only", name: "OAuth Only", methods: [{ type: "oauth", label: "Sign in" }], connections: [] },
      { id: "env-only", name: "Env Only", methods: [{ type: "env", label: "Environment" }], connections: [] },
    ],
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable({ timeout: APP_READY_TIMEOUT })
  await page.keyboard.press("Control+,")
  const settings = page.getByTestId("settings-screen")
  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()
  await settings.getByRole("button", { name: "Add provider", exact: true }).click()

  // The catalog is the server's integration list, not a list kept in the page: every preset that takes an API key is
  // offered directly, while sign-in-only and environment-only integrations stay out.
  for (const name of ["Alpha AI", "Beta Cloud", "Gamma Labs"])
    await expect(settings.getByText(name, { exact: true })).toBeVisible()

  for (const name of ["OAuth Only", "Env Only"]) await expect(settings.getByText(name, { exact: true })).toHaveCount(0)

  await settings.getByLabel("Search providers", { exact: true }).fill("gamma")
  await expect(settings.getByText("Gamma Labs", { exact: true })).toBeVisible()
  await expect(settings.getByText("Alpha AI", { exact: true })).toHaveCount(0)
})

test("removing a provider asks first and removes only the connection it shows", async ({ page }) => {
  const removals: string[] = []

  await mockWorkspace(page, {
    name: "ProviderRemoval",
    provider: {
      all: [
        { id: "openai", name: "OpenAI", models: { example: { id: "example", name: "Example Model" } } },
        { id: "anthropic", name: "Anthropic", models: { other: { id: "other", name: "Other Model" } } },
      ],
      connected: ["openai", "anthropic"],
      default: { providerID: "openai", modelID: "example" },
    },
    integrations: [
      {
        id: "openai",
        name: "OpenAI",
        methods: [{ type: "key", label: "API key" }],
        connections: [
          { type: "credential", id: "cred_work", label: "Work", method: "key" },
          { type: "credential", id: "cred_home", label: "Home", method: "key" },
        ],
      },
    ],
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  page.on("request", (request) => {
    const url = new URL(request.url())

    if (request.method() === "DELETE" && url.pathname.startsWith("/api/credential/")) removals.push(url.pathname)
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable({ timeout: APP_READY_TIMEOUT })
  await page.keyboard.press("Control+,")
  const settings = page.getByTestId("settings-screen")
  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()
  await settings.getByRole("button", { name: /OpenAI/ }).click()

  // The service name is fixed and the page adds no second connection of its own.
  await expect(settings.getByRole("heading", { name: "OpenAI", exact: true })).toBeVisible()
  await expect(settings.getByLabel("Display name", { exact: true })).toHaveCount(0)
  await expect(settings.getByRole("button", { name: "Add account", exact: true })).toHaveCount(0)

  await settings.getByRole("button", { name: "Disconnect", exact: true }).click()
  const confirm = page.getByRole("dialog", { name: "Remove Work?", exact: true })
  await expect(confirm).toBeVisible()
  await confirm.getByRole("button", { name: "Remove", exact: true }).click()
  await expect.poll(() => removals).toEqual(["/api/credential/cred_work"])
  await settings.getByRole("button", { name: "All providers", exact: true }).click()
  await expect(settings.getByRole("button", { name: /OpenAI/ })).toBeVisible()
  await expect(settings.getByRole("button", { name: /Anthropic/ })).toBeVisible()
})

test("the last provider cannot be removed", async ({ page }) => {
  await mockWorkspace(page, {
    name: "ProviderLast",
    provider: {
      all: [{ id: "openai", name: "OpenAI", models: { example: { id: "example", name: "Example Model" } } }],
      connected: ["openai"],
      default: { providerID: "openai", modelID: "example" },
    },
    integrations: [
      {
        id: "openai",
        name: "OpenAI",
        methods: [{ type: "key", label: "API key" }],
        connections: [{ type: "credential", id: "cred_only", label: "Work", method: "key" }],
      },
    ],
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable({ timeout: APP_READY_TIMEOUT })
  await page.keyboard.press("Control+,")
  const settings = page.getByTestId("settings-screen")
  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()
  await settings.getByRole("button", { name: /OpenAI/ }).click()
  await expect(settings.getByRole("heading", { name: "OpenAI", exact: true })).toBeVisible()
  await expect(settings.getByRole("button", { name: "Disconnect", exact: true })).toHaveCount(0)
})

test("provider detail shows the current connection and keeps a model draft when switching", async ({ page }) => {
  const state = { active: "cred_work" }
  await mockWorkspace(page, {
    name: "DetailConnections",
    provider: {
      all: [
        { id: "opencode", name: "OpenCode", models: { free: { id: "free", name: "Free" } } },
        { id: "openai", name: "OpenAI", models: { example: { id: "example", name: "Example" } } },
      ],
      connected: ["opencode", "openai"],
      default: { providerID: "openai", modelID: "example" },
    },
    integrations: () => [
      { id: "opencode", name: "OpenCode", methods: [{ type: "key", label: "API key" }], connections: [] },
      {
        id: "openai",
        name: "OpenAI",
        methods: [{ type: "key", label: "API key" }],
        connections: [
          { type: "credential" as const, id: "cred_work", label: "Work", method: "key" as const },
          { type: "credential" as const, id: "cred_home", label: "Home", method: "key" as const },
        ].toSorted((a, b) => Number(b.id === state.active) - Number(a.id === state.active)),
      },
    ],
    onCredentialActivate: (id) => {
      state.active = id
    },
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable({ timeout: APP_READY_TIMEOUT })
  await page.keyboard.press("Control+,")
  const settings = page.getByTestId("settings-screen")
  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()
  await settings.getByRole("button", { name: /OpenCode/ }).click()
  const current = settings.getByRole("button", { name: "Current connection" })
  await expect(current).toContainText("Default / free connection")
  await current.click()
  await expect(page.getByRole("menuitem", { name: "Add connection" })).toBeVisible()
  await page.getByRole("menuitemradio", { name: "Default / free connection" }).click()
  await settings.getByRole("button", { name: "All providers", exact: true }).click()
  await settings.getByRole("button", { name: /OpenAI/ }).click()
  await expect(current).toContainText("Work")
  await settings.getByRole("button", { name: "Add model", exact: true }).click()
  const modelID = settings.getByPlaceholder("Model ID")
  await modelID.fill("draft-model")
  await current.click()
  await page.getByRole("menuitemradio", { name: "Home", exact: true }).click()
  await expect(current).toContainText("Home")
  await expect(modelID).toHaveValue("draft-model")
})

test("fetching models marks saved models including hidden ones without selecting catalog-only models", async ({
  page,
}) => {
  await mockWorkspace(page, {
    name: "SavedFetchedModels",
    provider: {
      all: [{ id: "openai", name: "OpenAI", models: { catalog: { id: "catalog", name: "Catalog" } } }],
      connected: ["openai"],
      default: { providerID: "openai", modelID: "catalog" },
    },
    configEntries: [
      {
        type: "document",
        path: "/home/test/.blackbean/opencode.jsonc",
        info: {
          experimental: { model_list: { openai: { saved: { visible: true }, hidden: { visible: false } } } },
        },
      },
      { type: "directory", path: "/home/test/.blackbean", experimental: { global: true } },
    ],
    modelDiscovery: [{ id: "saved" }, { id: "hidden" }, { id: "catalog" }, { id: "new" }],
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable({ timeout: APP_READY_TIMEOUT })
  await page.keyboard.press("Control+,")
  const settings = page.getByTestId("settings-screen")
  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()
  await settings.getByRole("button", { name: /OpenAI/ }).click()
  await settings.getByRole("button", { name: "Fetch models" }).click()

  for (const id of ["saved", "hidden"]) {
    await expect(settings.getByRole("checkbox", { name: id, exact: true })).toBeChecked()
    await expect(settings.getByRole("checkbox", { name: id, exact: true })).toBeDisabled()
  }

  await expect(settings.getByRole("checkbox", { name: "catalog", exact: true })).not.toBeChecked()
  await expect(settings.getByRole("checkbox", { name: "new", exact: true })).not.toBeChecked()
})
