import { expect, test } from "@playwright/test"
import { SERVER } from "../utils/app"
import { APP_READY_TIMEOUT } from "../utils/waits"
import { mockWorkspace } from "../utils/workspace"

test("provider models are managed by source and a custom provider is added inside settings", async ({ page }) => {
  const errors: string[] = []

  page.on("pageerror", (error) => errors.push(error.message))
  await mockWorkspace(page, {
    name: "Providers",
    provider: {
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
    },
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await page.keyboard.press("Control+,")
  const settings = page.getByTestId("settings-screen")
  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()
  await settings.getByRole("button", { name: /Alpha/ }).click()
  await settings.getByRole("switch", { name: "Shared" }).focus()
  await page.keyboard.press("Space")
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
  await expect(settings.getByText("OpenAI Chat Completions", { exact: true })).toBeVisible()
  await settings.getByRole("button", { name: "Save", exact: true }).click()
  await expect(settings.getByText("Enter an API URL.", { exact: true })).toBeVisible()
  await expect(settings.getByText("Enter an API key.", { exact: true })).toBeVisible()
  await expect(settings.getByLabel("Protocol", { exact: true })).toBeVisible()
  await settings.getByLabel("Display name", { exact: true }).fill("Acme")
  await settings.getByLabel("Request URL", { exact: true }).fill("https://acme.test/v1")
  await settings.getByLabel("API key", { exact: true }).fill("sk-acme")
  await settings.getByLabel("Model ID", { exact: true }).fill("acme-large")
  await settings.getByLabel("Display name (optional)", { exact: true }).fill("Acme Large")
  expect(errors).toEqual([])

  const saved = page.waitForRequest(
    (request) => request.method() === "PATCH" && new URL(request.url()).pathname === "/api/experimental/config",
  )

  await settings.getByRole("button", { name: "Save", exact: true }).click()
  expect((await saved).postDataJSON()).toEqual({
    providers: {
      acme: {
        name: "Acme",
        package: "@ai-sdk/openai-compatible",
        settings: { baseURL: "https://acme.test/v1" },
        models: {
          "acme-large": {
            name: "Acme Large",
            limit: { context: 128000 },
            capabilities: { reasoning: { supported: false } },
          },
        },
      },
    },
  })
  await expect(settings.getByRole("button", { name: "Add provider", exact: true })).toBeVisible()
  expect(errors).toEqual([])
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
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await page.keyboard.press("Control+,")
  const settings = page.getByTestId("settings-screen")
  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()
  await settings.getByRole("button", { name: "Add provider", exact: true }).click()
  await settings.getByRole("button", { name: "Show more providers" }).click()
  await expect(page.getByRole("dialog", { name: "Integrations" })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(settings.getByRole("button", { name: "Custom", exact: true })).toBeVisible()
  await settings
    .locator(".settings-provider-row", { hasText: "OpenRouter" })
    .getByRole("button", { name: "Connect", exact: true })
    .click()
  const connect = page.getByRole("dialog", { name: "Connect OpenRouter", exact: true })
  await connect.getByPlaceholder("API key").fill("example-test-key")
  await connect.getByRole("button", { name: "Continue", exact: true }).click()
  await expect(connect).toBeHidden()
  expect(attempts).toEqual([
    { integrationID: "openrouter", body: expect.objectContaining({ key: "example-test-key" }) },
  ])
  const choices = page.getByRole("dialog", { name: "Connected to OpenRouter", exact: true })
  await choices.getByRole("option", { name: "Example Model", exact: true }).click()
  await expect(choices).toBeHidden()
  await settings.getByRole("button", { name: "All providers", exact: true }).click()
  await expect(settings.getByRole("button", { name: /OpenRouter/ })).toBeVisible()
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
  await page.keyboard.press("Control+,")
  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()
  await settings.getByRole("button", { name: /Beta/ }).click()
  await settings.getByRole("switch", { name: "Shared" }).focus()
  await page.keyboard.press("Space")
  await expect(settings.getByRole("switch", { name: "Shared" })).not.toBeChecked()
  await page.keyboard.press("Escape")
  await model.click()
  const picker = page.getByRole("dialog", { name: "Select model", exact: true })
  await expect(picker.getByRole("button", { name: "Manage models", exact: true })).toBeVisible()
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
  await add.getByLabel("Display name", { exact: true }).fill("Acme")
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
  await add.getByLabel("Display name", { exact: true }).fill("Acme")
  await add.getByLabel("Request URL", { exact: true }).fill("https://acme.test/v1")
  await add.getByLabel("API key", { exact: true }).fill("sk-acme")
  await add.getByLabel("Model ID", { exact: true }).fill("acme-large")

  const saved = page.waitForRequest(
    (request) => request.method() === "PATCH" && new URL(request.url()).pathname === "/api/experimental/config",
  )

  await add.getByRole("button", { name: "Save", exact: true }).click()
  await expect(add).toBeHidden()
  expect((await saved).postDataJSON()).toMatchObject({ providers: { acme: { name: "Acme" } } })
  await expect(editor).toHaveText("Keep this draft")
  await expect(picker).toBeVisible()
  await expect(search).toHaveValue("Example")
})

test("desktop model connections: adds a named preset from the picker", async ({ page }) => {
  const connected = { value: false }
  const attempts: unknown[] = []
  const accountLabel = { value: "" }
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
          ? [{ type: "credential", id: "cred_example", label: accountLabel.value, method: "key" }]
          : [],
      },
    ],
    onConnectKey: (input) => {
      attempts.push(input)
      // SAFETY: the key connect request body carries the account name as `label`; the mock only reads it back.
      accountLabel.value = (input.body as { label?: string }).label ?? ""
      connected.value = true
    },
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  const editor = page.locator('[data-component="composer-editor"]')
  await editor.fill("Keep this draft")
  await page.locator('[data-action="composer-model"]').click()
  const picker = page.getByRole("dialog", { name: "Select model", exact: true })
  await picker.getByRole("button", { name: "Add provider", exact: true }).click()
  const add = page.getByRole("dialog", { name: "Add provider", exact: true })
  await add
    .locator(".settings-provider-row", { hasText: "OpenRouter" })
    .getByRole("button", { name: "Connect", exact: true })
    .click()
  await expect(add).toBeHidden()
  const connect = page.getByRole("dialog", { name: "Connect OpenRouter", exact: true })
  // The service keeps the name the server gives it; only the connection being added is named.
  await expect(connect.getByLabel("Display name", { exact: true })).toHaveCount(0)
  await connect.getByLabel("Account name", { exact: true }).fill("Work key")
  await connect.getByPlaceholder("API key").fill("example-test-key")
  await connect.getByRole("button", { name: "Continue", exact: true }).click()
  await expect
    .poll(() => attempts)
    .toEqual([
      {
        integrationID: "openrouter",
        body: expect.objectContaining({ key: "example-test-key", label: "Work key" }),
      },
    ])
  await picker.getByRole("option", { name: /OpenRouter.*1 model/ }).click()
  await picker.getByRole("option", { name: /Example Model/ }).click()
  const selected = page.locator('[data-action="composer-model"]')
  await expect(selected).toContainText("OpenRouter")
  await expect(selected).toContainText("Work key")
  await expect(editor).toHaveText("Keep this draft")
  await page.locator('[data-action="composer-model"]').click()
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
  await picker.getByRole("option", { name: /OpenAI.*1 model/ }).click()
  const accountMenu = picker.getByRole("button", { name: /OpenAI.*Work/ })
  await expect(accountMenu).toBeVisible()
  await accountMenu.click()
  await page.getByRole("menuitemradio", { name: "Personal", exact: true }).click()
  await expect.poll(() => activated).toEqual(["cred_personal"])
  await expect(picker.getByRole("button", { name: /OpenAI.*Personal/ })).toBeVisible()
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
      { id: "beta", name: "Beta Cloud", methods: [{ type: "oauth", label: "Sign in" }], connections: [] },
      { id: "gamma", name: "Gamma Labs", methods: [{ type: "key", label: "API key" }], connections: [] },
      { id: "env-only", name: "Env Only", methods: [{ type: "env", label: "Environment" }], connections: [] },
    ],
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await page.keyboard.press("Control+,")
  const settings = page.getByTestId("settings-screen")
  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()
  await settings.getByRole("button", { name: "Add provider", exact: true }).click()

  // The catalog is the server's integration list, not a list kept in the page: every connectable preset is offered.
  for (const name of ["Alpha AI", "Beta Cloud", "Gamma Labs"])
    await expect(settings.getByText(name, { exact: true })).toBeVisible()
  await expect(settings.getByText("Env Only", { exact: true })).toHaveCount(0)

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
  await page.keyboard.press("Control+,")
  const settings = page.getByTestId("settings-screen")
  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()
  await settings.getByRole("button", { name: /OpenAI/ }).click()
  await expect(settings.getByRole("heading", { name: "OpenAI", exact: true })).toBeVisible()
  await expect(settings.getByRole("button", { name: "Disconnect", exact: true })).toHaveCount(0)
})
