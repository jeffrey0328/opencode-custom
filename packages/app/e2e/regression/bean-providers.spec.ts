import { expect, test } from "@playwright/test"
import { provider, SERVER } from "../utils/app"
import { APP_READY_TIMEOUT } from "../utils/waits"
import { mockWorkspace } from "../utils/workspace"

type Discovery = { models: { id: string }[] | undefined }

// A configurable provider that is not the built-in OpenCode catalog, so its model list stays manageable in Settings.
function configurable(modelID: string, name: string) {
  return {
    all: [
      {
        id: "alpha",
        name: "Alpha",
        models: { [modelID]: { id: modelID, name, cost: { input: 1, output: 1 }, limit: { context: 200_000 } } },
      },
    ],
    connected: ["alpha"],
    default: { providerID: "alpha", modelID },
  }
}

test("manages a configurable model before and after hiding it", async ({ page }) => {
  await mockWorkspace(page, {
    name: "FreeProvider",
    provider: configurable("free-one", "Free One"),
    configEntries: [
      {
        type: "document",
        path: "/home/test/.blackbean/opencode.jsonc",
        info: { experimental: { model_list: { alpha: { "free-one": { visible: true } } } } },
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
  await settings.getByRole("button", { name: /Alpha/ }).click()
  // The model list opens from the connection list's bottom entry instead of living on the detail page.
  await settings.getByRole("button", { name: "Manage models", exact: true }).click()
  const models = page.getByRole("dialog", { name: "Alpha", exact: true })
  const visible = models.getByRole("switch", { name: "Free One", exact: true })

  await expect(visible).toBeChecked()
  await visible.focus()
  await page.keyboard.press("Space")
  await expect(models.getByRole("switch", { name: "free-one", exact: true })).not.toBeChecked()
  await page.keyboard.press("Escape")
  await expect(models).toBeHidden()
  await settings.getByRole("button", { name: "Manage models", exact: true }).click()
  const hidden = models.getByRole("switch", { name: "free-one", exact: true })

  await hidden.focus()
  await page.keyboard.press("Space")
  await expect(models.getByRole("switch", { name: "Free One", exact: true })).toBeChecked()
  await page.keyboard.press("Escape")
  await expect(models).toBeHidden()
  await settings.getByRole("button", { name: "Manage models", exact: true }).click()
  await expect(models.getByRole("switch", { name: "Free One", exact: true })).toBeChecked()
})

test("keeps built-in free models in the picker and out of provider settings despite an old hidden setting", async ({
  page,
}) => {
  await mockWorkspace(page, {
    name: "BuiltinFreeModel",
    provider: provider({
      id: "free-one",
      name: "Free One",
      cost: { input: 0, output: 0 },
      experimental: { listed: true, builtinFree: true },
    }),
    configEntries: [
      {
        type: "document",
        path: "/home/test/.blackbean/opencode.jsonc",
        info: { experimental: { model_list: { opencode: { "free-one": { visible: false } } } } },
      },
      { type: "directory", path: "/home/test/.blackbean", experimental: { global: true } },
    ],
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await expect(page.locator('[data-action="composer-model"]')).toContainText("Free One", { timeout: APP_READY_TIMEOUT })
  await page.keyboard.press("Control+,")
  const settings = page.getByTestId("settings-screen")
  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()
  await expect(settings.getByText("No connected providers", { exact: true })).toBeVisible()
  await expect(settings.getByRole("button", { name: /OpenCode/ })).toHaveCount(0)
  await page.keyboard.press("Escape")
  await page.locator('[data-action="composer-model"]').click()
  await page
    .getByRole("dialog", { name: "Select model" })
    .getByRole("option", { name: /OpenCode 1 model/ })
    .click()
  await expect(
    page.getByRole("dialog", { name: "Select model" }).getByRole("option", { name: /Free One/ }),
  ).toBeVisible()
})

test("adds and deletes a personal model in two rounds", async ({ page }) => {
  await mockWorkspace(page, {
    name: "PersonalModel",
    provider: configurable("free-one", "Free One"),
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable({ timeout: APP_READY_TIMEOUT })
  await page.keyboard.press("Control+,")
  const settings = page.getByTestId("settings-screen")
  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()
  await settings.getByRole("button", { name: /Alpha/ }).click()
  await settings.getByRole("button", { name: "Manage models", exact: true }).click()
  const models = page.getByRole("dialog", { name: "Alpha", exact: true })

  for (let round = 0; round < 2; round++) {
    await models.getByRole("button", { name: "Add model", exact: true }).click()
    await models.getByPlaceholder("Model ID", { exact: true }).fill("personal-model")
    await models.getByRole("button", { name: "Save", exact: true }).click()
    const row = models.locator(".settings-provider-row").filter({ hasText: "personal-model" })
    await expect(row).toBeVisible()
    await row.getByRole("button", { name: "Delete", exact: true }).click()
    const confirm = page.getByRole("dialog", { name: "Delete personal-model?", exact: true })
    await expect(confirm).toBeVisible()
    await confirm.getByRole("button", { name: "Delete", exact: true }).click()
    await expect(row).toHaveCount(0)
  }

  await expect(models.getByRole("switch", { name: "Free One", exact: true })).toBeChecked()
})

test("manage models rows keep the name above the id and every control inside the dialog", async ({ page }) => {
  await mockWorkspace(page, {
    name: "ManageModelLayout",
    provider: configurable("paid-one", "Paid One"),
    configEntries: [
      {
        type: "document",
        path: "/home/test/.blackbean/opencode.jsonc",
        info: { experimental: { model_list: { alpha: { "paid-one": { visible: true } } } } },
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
  await settings.getByRole("button", { name: /Alpha/ }).click()
  await settings.getByRole("button", { name: "Manage models", exact: true }).click()
  const models = page.getByRole("dialog", { name: "Alpha", exact: true })
  const row = models.locator(".settings-provider-row").filter({ hasText: "Paid One" })
  const toggle = row.getByRole("switch", { name: "Paid One", exact: true })

  await expect(toggle).toBeVisible()

  const [dialog, title, box, name, meta, control] = await Promise.all([
    models.boundingBox(),
    models.locator('[data-slot="dialog-title"]').boundingBox(),
    row.boundingBox(),
    row.locator(".settings-provider-name").boundingBox(),
    row.locator(".settings-provider-model-meta").boundingBox(),
    toggle.boundingBox(),
  ])

  if (!dialog || !title || !box || !name || !meta || !control) throw new Error("manage models layout is not measurable")
  const inset = title.x - dialog.x
  expect(box.x).toBe(dialog.x + inset)
  expect(box.x + box.width).toBe(dialog.x + dialog.width - inset)
  expect(meta.x).toBe(name.x)
  expect(meta.y).toBeGreaterThan(name.y)
  expect(control.x + control.width).toBeLessThanOrEqual(dialog.x + dialog.width - inset)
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
  // Each provider's model list opens from its connection list's bottom entry.
  await settings.getByRole("button", { name: "Manage models", exact: true }).click()
  const models = page.getByRole("dialog", { name: "Alpha", exact: true })

  const visibility = page.waitForRequest(
    (request) => request.method() === "PATCH" && new URL(request.url()).pathname === "/api/experimental/config",
  )

  await models.getByRole("switch", { name: "Shared" }).focus()
  await page.keyboard.press("Space")

  expect((await visibility).postDataJSON()).toMatchObject({
    experimental: { model_list: { alpha: { shared: { visible: false } } } },
  })
  await expect(models.getByRole("switch", { name: "Shared" })).not.toBeChecked()
  expect(errors).toEqual([])
  await page.keyboard.press("Escape")
  await expect(models).toBeHidden()
  await settings.getByRole("button", { name: "All providers" }).click()
  await settings.getByRole("button", { name: /Beta/ }).click()
  await settings.getByRole("button", { name: "Manage models", exact: true }).click()
  // Hiding alpha's model leaves beta's same-named model visible.
  await expect(
    page.getByRole("dialog", { name: "Beta", exact: true }).getByRole("switch", { name: "Shared" }),
  ).toBeChecked()
  await page.keyboard.press("Escape")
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
  const context = settings.getByRole("slider", { name: "Max context for model acme-large", exact: true })
  const contextInput = settings.getByRole("textbox", { name: "Max context for model acme-large", exact: true })

  await context.press("Home")
  await expect(context).toHaveAttribute("aria-valuetext", "Default")
  await expect(contextInput).toHaveValue("")
  await contextInput.fill("32768")
  await expect(context).toHaveAttribute("aria-valuetext", "32768")
  await context.press("End")
  await expect(context).toHaveAttribute("aria-valuetext", "2000000")
  await expect(contextInput).toHaveValue("2000000")
  await contextInput.fill("32768")
  await expect(context).toHaveAttribute("aria-valuetext", "32768")

  const thinking = settings.getByRole("group", { name: "Thinking strength for model acme-large", exact: true })

  for (const level of ["Low", "Medium", "High", "Extra high", "Max"])
    await expect(thinking.getByRole("checkbox", { name: level, exact: true })).toBeVisible()

  await expect(thinking.getByRole("checkbox")).toHaveCount(5)
  await expect(thinking.getByRole("checkbox", { name: "Off", exact: true })).toHaveCount(0)
  await expect(settings.getByLabel("Output", { exact: true })).toHaveCount(0)
  await expect(settings.getByText("Output", { exact: true })).toHaveCount(0)
  await expect(settings.getByText("Input modalities", { exact: true })).toHaveCount(0)
  expect(errors).toEqual([])

  const saved = page.waitForRequest(
    (request) => request.method() === "PATCH" && new URL(request.url()).pathname === "/api/experimental/config",
  )

  await settings.getByRole("button", { name: "Add", exact: true }).click()
  expect(verified).toEqual([])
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
            limit: { context: 32768 },
            capabilities: { input: ["text"] },
          },
        },
      },
    },
  })
  // Saving opens the new provider's detail page: the connection list with its provider-level edit entry.
  await expect(settings.getByRole("heading", { name: "Acme", exact: true })).toBeVisible()
  await expect(settings.getByRole("button", { name: "Add provider", exact: true })).toHaveCount(0)
  await expect(settings.getByText("No connections yet", { exact: true })).toBeVisible()
  await expect(settings.getByRole("button", { name: "Add connection", exact: true })).toBeVisible()
  await expect(settings.getByRole("button", { name: "Edit", exact: true })).toBeVisible()
  expect(errors).toEqual([])

  // The saved model reaches the composer's picker.
  await page.keyboard.press("Escape")
  const model = page.locator('[data-action="composer-model"]')
  const picker = page.getByRole("dialog", { name: "Select model", exact: true })
  await model.click()
  await picker.getByRole("combobox", { name: "Search models", exact: true }).fill("acme-large")
  await expect(picker.locator('[data-option-key="acme:acme-large"]')).toBeVisible()
})

test("editing custom provider contexts removes older model-list overrides without losing other settings", async ({
  page,
}) => {
  await mockWorkspace(page, {
    name: "CustomProviderContextOverrides",
    provider: {
      all: [
        {
          id: "acme",
          name: "Acme",
          models: {
            visible: { id: "visible", name: "Visible model" },
            hidden: { id: "hidden", name: "Hidden model" },
          },
        },
      ],
      connected: ["acme"],
      default: {},
    },
    configEntries: [
      {
        type: "document",
        path: "/home/test/.blackbean/opencode.jsonc",
        info: {
          providers: {
            acme: {
              name: "Acme",
              package: "@ai-sdk/openai-compatible",
              settings: { baseURL: "https://acme.test/v1" },
              models: {
                visible: { name: "Visible model", limit: { context: 64000, output: 4096 } },
                hidden: { name: "Hidden model", limit: { context: 64000, output: 4096 } },
              },
            },
          },
          experimental: {
            model_list: {
              acme: {
                visible: { visible: true, parameters: { context: 200000, output: 8192, name: "Visible override" } },
                hidden: { visible: false, parameters: { context: 200000, output: 8192, name: "Hidden override" } },
              },
            },
          },
        },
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
  await settings.getByRole("button", { name: /Acme/ }).click()
  // The provider definition opens from the connection list's bottom edit entry.
  await settings.getByRole("button", { name: "Edit", exact: true }).click()
  const edit = page.getByRole("dialog", { name: "Edit custom provider", exact: true })

  for (const id of ["visible", "hidden"]) {
    const context = edit.getByRole("textbox", { name: `Max context for model ${id}`, exact: true })

    await expect(context).toHaveValue("200000")
    await context.fill("32768")
  }

  const saved = page.waitForRequest(
    (request) => request.method() === "PATCH" && new URL(request.url()).pathname === "/api/experimental/config",
  )

  await edit.getByRole("button", { name: "Save", exact: true }).click()
  const payload = (await saved).postDataJSON()

  expect(payload.providers.acme.models).toMatchObject({
    visible: { limit: { context: 32768, output: 4096 } },
    hidden: { limit: { context: 32768, output: 4096 } },
  })
  expect(payload.experimental.model_list.acme).toEqual({
    visible: { visible: true, parameters: { output: 8192, name: "Visible override" } },
    hidden: { visible: false, parameters: { output: 8192, name: "Hidden override" } },
  })
})

test("searches fetched models and keeps selections across the list", async ({ page }) => {
  await mockWorkspace(page, {
    name: "ModelSearch",
    configEntries: [
      { type: "document", path: "/home/test/.config/opencode/opencode.jsonc", info: { providers: {} } },
      { type: "directory", path: "/home/test/.config/opencode" },
    ],
    modelDiscovery: Array.from({ length: 23 }, (_, index) => ({
      id: `model-${String(index + 1).padStart(2, "0")}`,
      name: `Example ${String(index + 1).padStart(2, "0")}`,
    })),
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
  await settings.getByLabel("Model ID", { exact: true }).fill("model-01")
  await settings.getByRole("button", { name: "Fetch models", exact: true }).click()
  const fetched = page.getByRole("dialog", { name: "Fetched models", exact: true })
  await expect(fetched.getByRole("checkbox")).toHaveCount(23)
  await expect(fetched.getByRole("checkbox", { name: /model-01/ })).toBeDisabled()
  await fetched.getByRole("checkbox", { name: /model-02/ }).check()
  await expect(fetched.locator('[data-component="tag"]')).toHaveCSS("border-radius", "9999px")
  await page.emulateMedia({ colorScheme: "light" })

  const light = await fetched
    .locator('[data-component="tag"]')
    .evaluate((element) => getComputedStyle(element).backgroundColor)

  await page.emulateMedia({ colorScheme: "dark" })
  await expect
    .poll(() =>
      fetched.locator('[data-component="tag"]').evaluate((element) => getComputedStyle(element).backgroundColor),
    )
    .not.toBe(light)
  await expect(fetched.getByRole("checkbox", { name: /model-02/ })).toHaveCSS("border-radius", "4px")
  await fetched.getByRole("checkbox", { name: /model-12/ }).check()
  const search = fetched.getByRole("searchbox", { name: "Search models" })
  await search.fill("EXAMPLE 23")
  await expect(fetched.getByRole("checkbox", { name: /model-23/ })).toBeVisible()
  await search.fill("MODEL-02")
  await expect(fetched.getByRole("checkbox", { name: /model-02/ })).toBeChecked()
  await search.fill("no-such-model")
  await expect(fetched.getByText("No model results")).toBeVisible()
  await search.clear()
  await expect(fetched.getByRole("checkbox")).toHaveCount(23)
  await fetched.getByRole("button", { name: "Add selected", exact: true }).click()
  await expect(settings.getByLabel("Model ID", { exact: true })).toHaveCount(3)
  await expect(settings.getByLabel("Model ID", { exact: true }).nth(1)).toHaveValue("model-02")
  await expect(settings.getByLabel("Model ID", { exact: true }).nth(2)).toHaveValue("model-12")
})

test("fetching custom models lists them and saves selected models without verification", async ({
  page,
}) => {
  const discoveries: unknown[] = []
  const verified: { id: string }[] = []
  const updates: unknown[] = []
  const connections: unknown[] = []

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

      return "permission"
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
  const fetched = page.getByRole("dialog", { name: "Fetched models", exact: true })
  await expect(fetched.getByRole("checkbox", { name: "unselected" })).toBeVisible()
  expect(discoveries).toEqual([
    expect.objectContaining({ providerID: "acme", baseURL: "https://acme.test/v1", apiKey: "sk-acme" }),
  ])
  expect(verified).toEqual([])
  await expect(fetched.getByRole("checkbox", { name: /one/ })).toBeChecked()
  await expect(fetched.getByRole("checkbox", { name: /one/ })).toBeDisabled()
  await fetched.getByRole("checkbox", { name: "two", exact: true }).check()
  const apply = fetched.getByRole("button", { name: "Add selected", exact: true })
  const cancel = fetched.getByRole("button", { name: "Cancel", exact: true })
  await expect(apply).toBeEnabled()
  await expect(apply).toHaveCSS("background-image", "none")
  await expect(apply).toHaveCSS("box-shadow", "none")
  await expect(apply).toHaveCSS("text-shadow", "none")
  await expect(cancel).toHaveCSS("background-color", "rgba(0, 0, 0, 0)")
  await expect(cancel).toHaveCSS("background-image", "none")
  await fetched.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(fetched).toBeHidden()
  await expect(settings.getByLabel("Model ID", { exact: true })).toHaveValue("one")
  await settings.getByRole("button", { name: "Fetch models", exact: true }).click()
  await expect(fetched.getByRole("checkbox", { name: "two", exact: true })).not.toBeChecked()
  await fetched.getByRole("checkbox", { name: "two", exact: true }).check()
  await page.keyboard.press("Escape")
  await expect(fetched).toBeHidden()
  await expect(settings.getByLabel("API key", { exact: true })).toHaveValue("sk-acme")
  await expect(settings.getByLabel("Model ID", { exact: true })).toHaveValue("one")
  await settings.getByRole("button", { name: "Fetch models", exact: true }).click()
  await fetched.getByRole("checkbox", { name: "two", exact: true }).check()
  await fetched.getByRole("button", { name: "Add selected", exact: true }).click()
  await expect(fetched).toBeHidden()
  await expect(settings.getByLabel("API key", { exact: true })).toHaveValue("sk-acme")
  await settings.getByRole("button", { name: "Fetch models", exact: true }).click()
  await expect(fetched.getByRole("checkbox", { name: /two/ })).toBeChecked()
  await expect(fetched.getByRole("checkbox", { name: /two/ })).toBeDisabled()
  await expect(fetched.getByRole("checkbox", { name: /one/ })).toBeChecked()
  await expect(fetched.getByRole("checkbox", { name: /unselected/ })).not.toBeChecked()
  await expect(fetched.getByRole("button", { name: "Add selected", exact: true })).toBeDisabled()
  await fetched.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(fetched).toBeHidden()
  await expect(settings.getByLabel("API key", { exact: true })).toHaveValue("sk-acme")
  await expect(settings.getByLabel("Model ID", { exact: true })).toHaveCount(2)
  expect(verified).toEqual([])
  await settings.getByRole("button", { name: "Add", exact: true }).click()
  await expect(settings.getByRole("heading", { name: "Acme", exact: true })).toBeVisible()
  expect(updates).toHaveLength(1)
  expect(updates[0]).toMatchObject({ acme: { models: { one: expect.anything(), two: expect.anything() } } })
  expect(verified).toEqual([])
  expect(connections).toHaveLength(1)
})

test("saving discovered models does not call inference verification", async ({ page }) => {
  const verified: unknown[] = []
  const updates: unknown[] = []
  await mockWorkspace(page, {
    name: "GatewaySave",
    configEntries: [
      { type: "document", path: "/home/test/.config/opencode/opencode.jsonc", info: { providers: {} } },
      { type: "directory", path: "/home/test/.config/opencode" },
    ],
    modelDiscovery: [{ id: "claude-fable-5-2" }, { id: "claude-haiku-5-5" }],
    modelDiscoveryApiPath: "/v1",
    onModelVerify: (input) => {
      verified.push(input)

      return "authentication"
    },
    onConfigUpdate: (providers) => { updates.push(providers) },
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable({ timeout: APP_READY_TIMEOUT })
  await page.keyboard.press("Control+,")
  const settings = page.getByTestId("settings-screen")
  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()
  await settings.getByRole("button", { name: "Add provider", exact: true }).click()
  await settings.getByRole("button", { name: "Custom", exact: true }).click()
  await settings.getByLabel("Name", { exact: true }).fill("Gateway")
  await settings.getByLabel("Request URL", { exact: true }).fill("http://127.0.0.1:8788")
  await settings.getByLabel("API key", { exact: true }).fill("sk-gateway")
  await settings.getByRole("button", { name: "Fetch models", exact: true }).click()
  const fetched = page.getByRole("dialog", { name: "Fetched models", exact: true })
  await fetched.getByRole("checkbox", { name: "claude-fable-5-2", exact: true }).check()
  await fetched.getByRole("checkbox", { name: "claude-haiku-5-5", exact: true }).check()
  await fetched.getByRole("button", { name: "Add selected", exact: true }).click()
  await expect(settings.getByLabel("Request URL", { exact: true })).toHaveValue("http://127.0.0.1:8788/v1")
  await settings.getByRole("button", { name: "Add", exact: true }).click()
  await expect(settings.getByRole("heading", { name: "Gateway", exact: true })).toBeVisible()
  expect(verified).toEqual([])
  expect(updates.at(-1)).toMatchObject({ gateway: { settings: { baseURL: "http://127.0.0.1:8788/v1" } } })
  await settings.getByRole("button", { name: "Edit", exact: true }).click()
  await expect(page.getByLabel("Request URL", { exact: true })).toHaveValue("http://127.0.0.1:8788/v1")
})

test("a failed model list fetch reports outside the form and still permits a manually entered model", async ({
  page,
}) => {
  const verified: { id: string }[] = []
  const discovery: Discovery = { models: undefined }
  const discoveries: unknown[] = []
  await mockWorkspace(page, {
    name: "ManualModelAfterFetchFailure",
    configEntries: [
      { type: "document", path: "/home/test/.config/opencode/opencode.jsonc", info: { providers: {} } },
      { type: "directory", path: "/home/test/.config/opencode" },
    ],
    modelDiscovery: () => discovery.models,
    onModelDiscover: (input) => discoveries.push(input),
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
  // The failure reports in a toast; the fetched-model list stays closed until models arrive.
  await expect(page.getByRole("dialog", { name: "Fetched models" })).toHaveCount(0)

  const failed = page
    .locator('[data-testid^="toast-v2-"]')
    .filter({ hasText: "Could not fetch models. You can still add them manually." })

  await expect(failed).toBeVisible()
  discovery.models = []
  await failed.getByRole("button", { name: "Try again" }).click()
  const fetched = page.getByRole("dialog", { name: "Fetched models", exact: true })
  await expect(fetched.getByText("No model results", { exact: true })).toBeVisible()
  discovery.models = [{ id: "found-model" }]
  await fetched.getByRole("button", { name: "Fetch models", exact: true }).click()
  await expect(fetched.getByRole("checkbox", { name: "found-model", exact: true })).toBeVisible()
  expect(discoveries).toHaveLength(3)
  expect(verified).toEqual([])
  await page.keyboard.press("Escape")
  await expect(fetched).toBeHidden()
  await expect(settings.getByLabel("API key", { exact: true })).toHaveValue("sk-acme")
  await settings.getByLabel("Model ID", { exact: true }).fill("manual-model")
  await settings.getByRole("button", { name: "Add", exact: true }).click()
  await expect(settings.getByRole("heading", { name: "Acme", exact: true })).toBeVisible()
  expect(verified).toEqual([])
})

test("personal model parameter library saves an entry", async ({ page }) => {
  await mockWorkspace(page, {
    name: "PersonalModelParameters",
    configEntries: [
      {
        type: "document",
        info: { experimental: { model_parameters: { existing: { name: "Existing", context: 32768, output: 4096 } } } },
      },
    ],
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

  const existing = library.locator(".settings-provider-row").filter({ hasText: "Existing" })
  await existing.getByRole("button", { name: "Edit", exact: true }).click()
  await expect(library.getByRole("slider", { name: "Max context for model existing", exact: true })).toHaveAttribute(
    "aria-valuetext",
    "32768",
  )
  await expect(library.getByRole("textbox", { name: "Max context for model existing", exact: true })).toHaveValue(
    "32768",
  )
  await library.getByLabel("Display name (optional)", { exact: true }).fill("Renamed")

  const renamed = page.waitForRequest(
    (request) => request.method() === "PATCH" && new URL(request.url()).pathname === "/api/experimental/config",
  )

  await library.getByRole("button", { name: "Save", exact: true }).click()
  expect((await renamed).postDataJSON()).toMatchObject({
    experimental: { model_parameters: { existing: { name: "Renamed", context: 32768, output: 4096 } } },
  })
  await expect(library.locator(".settings-provider-row").filter({ hasText: "Renamed" })).toBeVisible()
  await library.getByRole("button", { name: "Add model", exact: true }).click()
  await library.getByPlaceholder("Model ID", { exact: true }).fill("personal-model")
  await library.getByLabel("Display name (optional)", { exact: true }).fill("Personal Model")
  const context = library.getByRole("slider", { name: "Max context for model personal-model", exact: true })
  const contextInput = library.getByRole("textbox", { name: "Max context for model personal-model", exact: true })

  await context.press("Home")
  await expect(context).toHaveAttribute("aria-valuetext", "Default")
  await expect(contextInput).toHaveValue("")
  await contextInput.fill("32768")
  await expect(context).toHaveAttribute("aria-valuetext", "32768")
  await contextInput.clear()
  await expect(context).toHaveAttribute("aria-valuetext", "Default")
  await expect(contextInput).toHaveValue("")
  await contextInput.fill("0")
  await expect(library.getByRole("button", { name: "Save", exact: true })).toBeDisabled()
  await contextInput.clear()
  await context.press("End")
  await expect(context).toHaveAttribute("aria-valuetext", "2000000")
  await expect(contextInput).toHaveValue("2000000")
  await context.press("Home")
  await context.press("PageUp")
  await expect(context).toHaveAttribute("aria-valuetext", "32000")
  await context.press("PageUp")
  await expect(context).toHaveAttribute("aria-valuetext", "64000")
  await expect(contextInput).toHaveValue("64000")

  const thinking = library.getByRole("group", { name: "Thinking strength", exact: true })

  for (const level of ["Low", "Medium", "High", "Extra high", "Max"])
    await expect(thinking.getByRole("checkbox", { name: level, exact: true })).toBeVisible()

  await expect(thinking.getByRole("checkbox")).toHaveCount(5)
  await expect(thinking.getByRole("checkbox", { name: "Off", exact: true })).toHaveCount(0)
  await expect(library.getByLabel("Output", { exact: true })).toHaveCount(0)
  await expect(library.getByText("Output", { exact: true })).toHaveCount(0)
  await thinking.getByRole("checkbox", { name: "High", exact: true }).check()

  const saved = page.waitForRequest(
    (request) => request.method() === "PATCH" && new URL(request.url()).pathname === "/api/experimental/config",
  )

  await library.getByRole("button", { name: "Save", exact: true }).click()

  expect((await saved).postDataJSON()).toMatchObject({
    experimental: {
      model_parameters: { "personal-model": { name: "Personal Model", context: 64000, levels: ["high"] } },
    },
  })
  const row = library.locator(".settings-provider-row").filter({ hasText: "personal-model" })
  await expect(row).toContainText("Max context 64000")
  await row.getByRole("button", { name: "Edit", exact: true }).click()
  await expect(library.getByPlaceholder("Model ID", { exact: true })).toHaveValue("personal-model")
  await expect(library.getByLabel("Display name (optional)", { exact: true })).toHaveValue("Personal Model")
  await expect(context).toHaveAttribute("aria-valuetext", "64000")
  await expect(contextInput).toHaveValue("64000")
  await expect(thinking.getByRole("checkbox", { name: "High", exact: true })).toBeChecked()
})

test("provider detail edit dialog shows the protocol, request URL and each model's context and thinking", async ({
  page,
}) => {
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
              models: {
                "acme-large": {
                  name: "Acme Large",
                  limit: { context: 256000, output: 8192 },
                  capabilities: { reasoning: { supported: true, effort: ["low", "medium", "xhigh", "max"] } },
                },
              },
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

  // The detail page is the connection list; the service name is the heading and the provider definition opens
  // from the bottom edit entry.
  await expect(settings.getByRole("heading", { name: "Acme", exact: true })).toBeVisible()
  await expect(settings.getByText("No connections yet", { exact: true })).toBeVisible()
  await settings.getByRole("button", { name: "Edit", exact: true }).click()
  const edit = page.getByRole("dialog", { name: "Edit custom provider", exact: true })
  await expect(edit).toBeVisible()

  await expect(edit.getByText("OpenAI Responses", { exact: true })).toBeVisible()
  await expect(edit.getByLabel("Request URL", { exact: true })).toHaveValue("https://acme.test/v1")

  const context = edit.getByRole("slider", { name: "Max context for model acme-large", exact: true })
  const contextInput = edit.getByRole("textbox", { name: "Max context for model acme-large", exact: true })
  await expect(contextInput).toHaveValue("256000")
  await contextInput.fill("32768")
  await expect(context).toHaveAttribute("aria-valuetext", "32768")
  await context.press("End")
  await expect(contextInput).toHaveValue("2000000")

  const thinking = edit.getByRole("group", { name: "Thinking strength for model acme-large", exact: true })
  await expect(thinking.getByRole("checkbox", { name: "Low", exact: true })).toBeChecked()
  await expect(thinking.getByRole("checkbox", { name: "Medium", exact: true })).toBeChecked()
  await expect(thinking.getByRole("checkbox", { name: "High", exact: true })).not.toBeChecked()
  await expect(thinking.getByRole("checkbox", { name: "Extra high", exact: true })).toBeChecked()
  await expect(thinking.getByRole("checkbox", { name: "Max", exact: true })).toBeChecked()

  await edit.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(edit).toBeHidden()
  // Cancel returns to the connection list.
  await expect(settings.getByRole("heading", { name: "Acme", exact: true })).toBeVisible()
  await expect(settings.getByText("No connections yet", { exact: true })).toBeVisible()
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
  const context = settings.getByRole("slider", { name: "Max context for model example", exact: true })
  const contextInput = settings.getByRole("textbox", { name: "Max context for model example", exact: true })

  await contextInput.fill("32768")
  await expect(context).toHaveAttribute("aria-valuetext", "32768")
  await context.press("End")
  await expect(contextInput).toHaveValue("2000000")
  await contextInput.clear()
  await expect(contextInput).toHaveValue("")
  await expect(context).toHaveAttribute("aria-valuetext", "Default")
  await settings.getByRole("button", { name: "Add", exact: true }).click()
  expect(verified).toEqual([])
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
  await expect(settings.getByRole("radio", { name: "API key", exact: true })).toBeChecked()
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
  await settings.getByRole("button", { name: "Manage models", exact: true }).click()
  const models = page.getByRole("dialog", { name: "Alpha", exact: true })
  await models.getByRole("switch", { name: "Shared" }).focus()
  await page.keyboard.press("Space")
  await expect(models.getByRole("switch", { name: "Shared" })).not.toBeChecked()
  await page.keyboard.press("Escape")
  await expect(models).toBeHidden()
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
  await settings.getByRole("button", { name: "Manage models", exact: true }).click()
  const betaModels = page.getByRole("dialog", { name: "Beta", exact: true })
  await betaModels.getByRole("switch", { name: "Shared" }).focus()
  await page.keyboard.press("Space")
  await expect(betaModels.getByRole("switch", { name: "Shared" })).not.toBeChecked()
  await page.keyboard.press("Escape")
  await expect(betaModels).toBeHidden()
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
  const connections: unknown[] = []
  await mockWorkspace(page, {
    name: "ModelCustomSave",
    modelSuggestions: [{ id: "acme-large", context: 128000 }],
    modelDiscovery: [{ id: "acme-large" }, { id: "acme-second" }, { id: "acme-third" }],
    onConnectKey: (input) => {
      connections.push(input)
    },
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
  await add.getByRole("button", { name: "Fetch models", exact: true }).click()
  const fetched = page.getByRole("dialog", { name: "Fetched models", exact: true })
  await expect(fetched.getByRole("checkbox", { name: /acme-large/ })).toBeDisabled()
  await fetched.getByRole("checkbox", { name: "acme-second", exact: true }).check()
  await fetched.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(fetched).toBeHidden()
  await expect(add.getByLabel("API key", { exact: true })).toHaveValue("sk-acme")
  await expect(add.getByLabel("Model ID", { exact: true })).toHaveValue("acme-large")
  await add.getByRole("button", { name: "Fetch models", exact: true }).click()
  await fetched.getByRole("checkbox", { name: "acme-second", exact: true }).check()
  await page.keyboard.press("Escape")
  await expect(fetched).toBeHidden()
  await expect(add.getByLabel("Name", { exact: true })).toHaveValue("Acme")
  await expect(add.getByLabel("API key", { exact: true })).toHaveValue("sk-acme")
  await add.getByRole("button", { name: "Fetch models", exact: true }).click()
  await fetched.getByRole("checkbox", { name: "acme-second", exact: true }).check()
  await fetched.getByRole("button", { name: "Add selected", exact: true }).click()
  await expect(fetched).toBeHidden()
  await expect(add.getByLabel("Model ID", { exact: true })).toHaveCount(2)

  const saved = page.waitForRequest(
    (request) => request.method() === "PATCH" && new URL(request.url()).pathname === "/api/experimental/config",
  )

  await add.getByRole("button", { name: "Add", exact: true }).click()
  await expect(add).toBeHidden()
  expect((await saved).postDataJSON()).toMatchObject({ providers: { acme: { name: "Acme" } } })
  await expect(editor).toHaveText("Keep this draft")
  await expect(picker).toBeVisible()
  await expect(search).toHaveValue("Example")
  await picker.getByRole("button", { name: "Add provider", exact: true }).click()
  await add.getByRole("button", { name: "Custom", exact: true }).click()
  await add.getByLabel("Name", { exact: true }).fill("Acme")
  await add.getByLabel("Request URL", { exact: true }).fill("https://acme.test/v1")
  await add.getByLabel("API key", { exact: true }).fill("sk-acme-second")
  await add.getByLabel("Model ID", { exact: true }).fill("acme-large")
  await add.getByRole("button", { name: "Fetch models", exact: true }).click()
  await expect(fetched.getByRole("checkbox", { name: /acme-large/ })).toBeChecked()
  await expect(fetched.getByRole("checkbox", { name: "acme-second", exact: true })).toBeEnabled()
  await fetched.getByRole("checkbox", { name: "acme-second", exact: true }).check()
  await fetched.getByRole("checkbox", { name: "acme-third", exact: true }).check()
  await fetched.getByRole("button", { name: "Add selected", exact: true }).click()
  await expect(add.getByLabel("API key", { exact: true })).toHaveValue("sk-acme-second")
  await add.getByRole("button", { name: "Add", exact: true }).click()
  await expect(add).toBeHidden()
  await expect(picker).toBeVisible()
  expect(connections).toEqual([
    expect.objectContaining({ integrationID: "acme", body: expect.objectContaining({ key: "sk-acme" }) }),
    expect.objectContaining({ integrationID: "acme", body: expect.objectContaining({ key: "sk-acme-second" }) }),
  ])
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
  // The account menu leaves with an exit animation; wait for it to be gone before reading the picker rows.
  await expect(page.getByRole("menu")).toBeHidden()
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
  const connections = settings.getByRole("radiogroup", { name: "OpenAI", exact: true })
  await connections
    .locator(".settings-provider-account-row")
    .filter({ has: page.getByRole("radio", { name: "Personal", exact: true }) })
    .getByRole("button", { name: "Edit", exact: true })
    .click()
  await settings.getByLabel("Name", { exact: true }).fill("Office AI")
  await settings.getByRole("button", { name: "Save", exact: true }).click()
  await expect(connections.getByRole("radio", { name: "Office AI", exact: true })).toBeChecked()
  await expect(settings.getByRole("heading", { name: "OpenAI", exact: true })).toBeVisible()
  // This case owns connection switching and draft retention; the Escape-closes-settings contract lives in the
  // settings keepers, so close through the dialog's Close button and wait for it to leave.
  await settings.getByRole("button", { name: "Close", exact: true }).click()
  await expect(settings).toBeHidden()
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

  // The catalog is the server's integration list, not a list kept in the page: every preset that has a way to connect
  // is offered directly, including sign-in-only providers, while environment-only integrations stay out.
  for (const name of ["Alpha AI", "Beta Cloud", "Gamma Labs", "OAuth Only"])
    await expect(settings.getByText(name, { exact: true })).toBeVisible()

  await expect(settings.getByText("Env Only", { exact: true })).toHaveCount(0)

  await settings.getByLabel("Search providers", { exact: true }).fill("gamma")
  await expect(settings.getByText("Gamma Labs", { exact: true })).toBeVisible()
  await expect(settings.getByText("Alpha AI", { exact: true })).toHaveCount(0)
})

test("adding an OpenAI preset offers Sign in with ChatGPT and API key, and cancelling returns to the choice", async ({
  page,
}) => {
  const attempts: unknown[] = []
  const cancelled: string[] = []
  await mockWorkspace(page, {
    name: "PresetSignInChoice",
    provider: { all: [], connected: [], default: {} },
    integrations: [
      {
        id: "openai",
        name: "OpenAI",
        methods: [
          { type: "key", label: "API key" },
          { id: "chatgpt-browser", type: "oauth", label: "Codex browser (legacy)" },
          { id: "chatgpt-token-sharing", type: "oauth", label: "Sign in with ChatGPT" },
        ],
        connections: [],
      },
    ],
    onIntegrationOAuth: (input) => {
      attempts.push(input)

      return { url: "https://auth.example.test/authorize" }
    },
    onIntegrationOAuthCancel: (id) => cancelled.push(id),
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable({ timeout: APP_READY_TIMEOUT })
  await page.keyboard.press("Control+,")
  const settings = page.getByTestId("settings-screen")
  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()
  await settings.getByRole("button", { name: "Add provider", exact: true }).click()
  await settings
    .locator(".settings-provider-row", { hasText: "OpenAI" })
    .getByRole("button", { name: "Add", exact: true })
    .click()

  // Both current ways are prominent; the legacy sign-in stays available below them.
  await expect(settings.getByRole("button", { name: "Sign in with ChatGPT", exact: true })).toBeVisible()
  await expect(settings.getByRole("button", { name: "API key", exact: true })).toBeVisible()
  await expect(settings.getByText("Other sign-in methods", { exact: true })).toBeVisible()
  await expect(settings.getByText("Codex browser (legacy)", { exact: true })).toBeVisible()

  // The sign-in runs inside the Add provider page without opening another dialog.
  await settings.getByRole("button", { name: "Sign in with ChatGPT", exact: true }).click()
  await expect(settings.getByText("Waiting for authorization", { exact: true })).toBeVisible()
  await expect(page.getByRole("dialog", { name: "Add provider", exact: true })).toHaveCount(0)
  await expect
    .poll(() => attempts)
    .toEqual([
      expect.objectContaining({
        integrationID: "openai",
        body: expect.objectContaining({ methodID: "chatgpt-token-sharing" }),
      }),
    ])

  // Back cancels the pending attempt and returns to the method choice without leaving an error behind.
  await settings.getByRole("button", { name: "OpenAI", exact: true }).click()
  await expect(settings.getByRole("button", { name: "Sign in with ChatGPT", exact: true })).toBeVisible()
  await expect(settings.getByText("Waiting for authorization", { exact: true })).toHaveCount(0)
  await expect(settings.getByRole("alert")).toHaveCount(0)
  await expect.poll(() => cancelled).toEqual(["con_mock_1"])

  // The API key choice keeps the existing preset form, and cancelling it returns to the choice as well.
  await settings.getByRole("button", { name: "API key", exact: true }).click()
  await expect(settings.getByLabel("Name", { exact: true })).toHaveValue("OpenAI")
  await expect(settings.getByLabel("API key", { exact: true })).toBeVisible()
  await settings.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(settings.getByRole("button", { name: "Sign in with ChatGPT", exact: true })).toBeVisible()
})

test("a sign-in-only preset is added from the provider settings and returns to its settings page", async ({ page }) => {
  const state = { signedIn: false }
  const attempts: unknown[] = []
  await mockWorkspace(page, {
    name: "LoginOnlyPreset",
    provider: () => ({
      all: state.signedIn
        ? [{ id: "github-copilot", name: "GitHub Copilot", models: { example: { id: "example", name: "Example" } } }]
        : [],
      connected: state.signedIn ? ["github-copilot"] : [],
      default: {},
    }),
    integrations: () => [
      {
        id: "github-copilot",
        name: "GitHub Copilot",
        methods: [{ id: "device", type: "oauth", label: "Sign in with GitHub" }],
        connections: state.signedIn
          ? [{ type: "credential" as const, id: "cred_gh", label: "Work", method: "oauth" as const }]
          : [],
      },
    ],
    onIntegrationOAuth: (input) => {
      attempts.push(input)

      return { url: "https://auth.example.test/device?user_code=GH12-3456" }
    },
    onIntegrationOAuthStatus: () => (state.signedIn ? "complete" : "pending"),
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable({ timeout: APP_READY_TIMEOUT })
  await page.keyboard.press("Control+,")
  const settings = page.getByTestId("settings-screen")
  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()
  await settings.getByRole("button", { name: "Add provider", exact: true }).click()
  const row = settings.locator(".settings-provider-row", { hasText: "GitHub Copilot" })
  await expect(row).toBeVisible()
  await row.getByRole("button", { name: "Add", exact: true }).click()

  // A lone sign-in method starts at once; there is no API key form in the way.
  await expect(settings.getByText("Waiting for authorization", { exact: true })).toBeVisible()
  await expect(settings.getByLabel("API key", { exact: true })).toHaveCount(0)
  await expect
    .poll(() => attempts)
    .toEqual([
      expect.objectContaining({
        integrationID: "github-copilot",
        body: expect.objectContaining({ methodID: "device" }),
      }),
    ])

  state.signedIn = true
  await expect(settings.getByRole("heading", { name: "GitHub Copilot", exact: true })).toBeVisible({
    timeout: 10_000,
  })
  await expect(settings.getByRole("radio", { name: "Work", exact: true })).toBeVisible()
  await expect(settings.getByRole("radio", { name: "Work", exact: true })).toBeChecked()
})

test("model picker add flow offers sign-in and API key, and a finished sign-in selects the new provider's model", async ({
  page,
}) => {
  const state = { signedIn: false }
  await mockWorkspace(page, {
    name: "PickerSignInPreset",
    provider: () => ({
      all: [
        { id: "alpha", name: "Alpha", models: { base: { id: "base", name: "Base Model" } } },
        ...(state.signedIn
          ? [{ id: "openai", name: "OpenAI", models: { example: { id: "example", name: "Example Model" } } }]
          : []),
      ],
      connected: state.signedIn ? ["alpha", "openai"] : ["alpha"],
      default: { providerID: "alpha", modelID: "base" },
    }),
    integrations: () => [
      {
        id: "openai",
        name: "OpenAI",
        methods: [
          { type: "key", label: "API key" },
          { id: "chatgpt-token-sharing", type: "oauth", label: "Sign in with ChatGPT" },
        ],
        connections: state.signedIn
          ? [{ type: "credential" as const, id: "cred_chatgpt", label: "ChatGPT", method: "oauth" as const }]
          : [],
      },
    ],
    onIntegrationOAuth: () => ({ url: "https://auth.example.test/authorize" }),
    onIntegrationOAuthStatus: () => (state.signedIn ? "complete" : "pending"),
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  const editor = page.locator('[data-component="composer-editor"]')
  await expect(editor).toBeEditable({ timeout: APP_READY_TIMEOUT })
  await editor.fill("Keep this draft")
  await page.locator('[data-action="composer-model"]').click()
  const picker = page.getByRole("dialog", { name: "Select model", exact: true })
  await picker.getByRole("button", { name: "Add provider", exact: true }).click()
  const add = page.getByRole("dialog", { name: "Add provider", exact: true })
  await add
    .locator(".settings-provider-row", { hasText: "OpenAI" })
    .getByRole("button", { name: "Add", exact: true })
    .click()

  await expect(add.getByRole("button", { name: "Sign in with ChatGPT", exact: true })).toBeVisible()
  await expect(add.getByRole("button", { name: "API key", exact: true })).toBeVisible()
  await add.getByRole("button", { name: "Sign in with ChatGPT", exact: true }).click()
  await expect(add.getByText("Waiting for authorization", { exact: true })).toBeVisible()

  state.signedIn = true
  await expect(add).toBeHidden({ timeout: 10_000 })
  await expect(picker).toBeVisible()
  await expect(editor).toHaveText("Keep this draft")
  await page.keyboard.press("Escape")
  const selected = page.locator('[data-action="composer-model"]')
  await expect(selected).toContainText("OpenAI")
  await expect(selected).toContainText("Example Model")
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
    integrations: () => [
      {
        id: "openai",
        name: "OpenAI",
        methods: [{ type: "key", label: "API key" }],
        connections: [
          { type: "credential", id: "cred_work", label: "Work", method: "key" },
          { type: "credential", id: "cred_home", label: "Home", method: "key" },
        ].filter((item) => !removals.includes(`/api/credential/${item.id}`)),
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

  const group = settings.getByRole("radiogroup", { name: "OpenAI", exact: true })
  await group
    .locator(".settings-provider-account-row")
    .filter({ has: page.getByRole("radio", { name: "Work", exact: true }) })
    .getByRole("button", { name: "Delete", exact: true })
    .click()
  const confirm = page.getByRole("dialog", { name: "Remove Work?", exact: true })
  await expect(confirm).toBeVisible()
  await confirm.getByRole("button", { name: "Delete", exact: true }).click()
  await expect.poll(() => removals).toEqual(["/api/credential/cred_work"])
  await settings.getByRole("button", { name: "All providers", exact: true }).click()
  await expect(settings.getByRole("button", { name: /OpenAI/ })).toBeVisible()
  await expect(settings.getByRole("button", { name: /Anthropic/ })).toBeVisible()
})

test("the last provider connection can be removed after confirmation", async ({ page }) => {
  const removals: string[] = []
  await mockWorkspace(page, {
    name: "ProviderLast",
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
        connections: removals.length ? [] : [{ type: "credential", id: "cred_only", label: "Work", method: "key" }],
      },
    ],
    onCredentialRemove: (id) => {
      removals.push(id)
    },
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable({ timeout: APP_READY_TIMEOUT })
  await page.keyboard.press("Control+,")
  const settings = page.getByTestId("settings-screen")
  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()
  await settings.getByRole("button", { name: /OpenAI/ }).click()
  await expect(settings.getByRole("heading", { name: "OpenAI", exact: true })).toBeVisible()
  await settings.getByRole("button", { name: "Delete", exact: true }).click()
  const confirm = page.getByRole("dialog", { name: "Remove Work?", exact: true })
  await confirm.getByRole("button", { name: "Cancel", exact: true }).click()
  expect(removals).toEqual([])
  await settings.getByRole("button", { name: "Delete", exact: true }).click()
  await confirm.getByRole("button", { name: "Delete", exact: true }).click()
  await expect.poll(() => removals).toEqual(["cred_only"])
})

test("adding another custom provider connection uses a clean account form and keeps both connections", async ({
  page,
}) => {
  const state = { active: "cred_work", added: false, generation: 0 }
  const connections: unknown[] = []
  const patches: unknown[] = []
  const verified: unknown[] = []

  page.on("request", (request) => {
    if (request.method() === "PATCH" && new URL(request.url()).pathname === "/api/experimental/config")
      patches.push(request.postDataJSON())
  })
  await mockWorkspace(page, {
    name: "CustomProviderAdditionalConnection",
    modelDiscovery: [{ id: "home-model" }, { id: "example" }],
    provider: {
      all: [{ id: "acme", name: "Acme", models: { example: { id: "example", name: "Example" } } }],
      connected: ["acme"],
      default: { providerID: "acme", modelID: "example" },
    },
    integrations: () => [
      {
        id: "acme",
        name: "Acme",
        methods: [{ type: "key", label: "API key" }],
        connections: [
          { type: "credential" as const, id: "cred_work", label: "Work", method: "key" as const },
          ...(state.added
            ? [
                {
                  type: "credential" as const,
                  id: state.generation === 1 ? "cred_home" : `cred_home_${state.generation}`,
                  label: "Home",
                  method: "key" as const,
                },
              ]
            : []),
        ].toSorted((a, b) => Number(b.id === state.active) - Number(a.id === state.active)),
      },
    ],
    configEntries: [
      {
        type: "document",
        path: "/home/test/.blackbean/opencode.jsonc",
        info: {
          providers: {
            acme: {
              name: "Acme",
              package: "@ai-sdk/openai-compatible",
              settings: { baseURL: "https://acme.test/v1" },
              models: { example: { name: "Example", limit: { context: 64000, output: 4096 } } },
            },
          },
        },
      },
      { type: "directory", path: "/home/test/.blackbean", experimental: { global: true } },
    ],
    onConnectKey: (input) => {
      connections.push(input)

      if (connections.length === 1) return { error: "Invalid API key" }

      state.added = true
      state.generation++
      state.active = state.generation === 1 ? "cred_home" : `cred_home_${state.generation}`
    },
    onCredentialActivate: (id) => {
      state.active = id
    },
    onCredentialRemove: () => {
      state.added = false
      state.active = "cred_work"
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
  await settings.getByRole("button", { name: /Acme/ }).click()
  const group = settings.getByRole("radiogroup", { name: "Acme", exact: true })

  const row = (name: string) =>
    group.locator(".settings-provider-account-row").filter({
      has: page.getByRole("radio", { name, exact: true }),
    })

  await expect(group.getByRole("radio", { name: "Work", exact: true })).toBeChecked()
  await expect(settings.getByRole("button", { name: "Edit", exact: true })).toHaveCount(1)
  await expect(settings.getByRole("button", { name: "Manage models", exact: true })).toBeVisible()
  await row("Work").getByRole("button", { name: "Edit", exact: true }).click()
  await expect(settings.getByRole("heading", { name: "Edit", exact: true })).toBeVisible()
  await settings.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(group.getByRole("radio", { name: "Work", exact: true })).toBeChecked()
  await settings.getByRole("button", { name: "Add connection", exact: true }).click()
  await expect(settings.getByRole("heading", { name: "Add connection", exact: true })).toBeVisible()
  await expect(page.getByRole("dialog", { name: "Edit custom provider", exact: true })).toHaveCount(0)
  const url = settings.getByLabel("Request URL", { exact: true })
  const model = settings.getByLabel("Model ID", { exact: true })
  const account = settings.getByLabel("Name", { exact: true })
  const key = settings.getByLabel("API key", { exact: true })

  await expect(account).toHaveValue("Acme")
  await expect(key).toHaveValue("")
  await expect(url).toHaveValue("https://acme.test/v1")
  await expect(model).toHaveValue("")
  await expect(key).toHaveAttribute("type", "password")
  await account.fill("Discarded")
  await key.fill("discarded-key")
  await settings.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(settings.getByRole("heading", { name: "Acme", exact: true })).toBeVisible()
  await expect(group.getByRole("radio", { name: "Work", exact: true })).toBeChecked()
  expect(connections).toEqual([])
  await settings.getByRole("button", { name: "Add connection", exact: true }).click()
  await expect(settings.getByRole("heading", { name: "Add connection", exact: true })).toBeVisible()
  await expect(account).toHaveValue("Acme")
  await expect(key).toHaveValue("")
  await expect(url).toHaveValue("https://acme.test/v1")
  await expect(model).toHaveValue("")
  await account.fill("Home")
  await url.fill("https://home.acme.test/v1")
  await model.fill("home-model")
  await key.fill("bad-test-key")
  await settings.getByRole("button", { name: "Add", exact: true }).click()
  await expect(settings.getByText("Invalid API key", { exact: true })).toBeVisible()
  await expect(account).toHaveValue("Home")
  await expect(key).toHaveValue("bad-test-key")
  await expect(url).toHaveValue("https://home.acme.test/v1")
  await expect(model).toHaveValue("home-model")
  await key.fill("home-test-key")
  await settings.getByRole("button", { name: "Add", exact: true }).click()
  await expect
    .poll(() => connections)
    .toEqual([
      { integrationID: "acme", body: expect.objectContaining({ key: "bad-test-key", label: "Home" }) },
      { integrationID: "acme", body: expect.objectContaining({ key: "home-test-key", label: "Home" }) },
    ])
  await expect(settings.getByRole("heading", { name: "Acme", exact: true })).toBeVisible()
  await expect(group.getByRole("radio", { name: "Home", exact: true })).toBeChecked()
  expect(verified).toEqual([])
  expect(patches).toContainEqual(
    expect.objectContaining({
      experimental: expect.objectContaining({
        model_credential: "cred_home",
        model_reset: true,
        model_base_url: "https://home.acme.test/v1",
        model_list: expect.objectContaining({ acme: expect.objectContaining({ "home-model": expect.anything() }) }),
      }),
    }),
  )
  await group.getByRole("radio", { name: "Work", exact: true }).check()
  await expect(group.getByRole("radio", { name: "Work", exact: true })).toBeChecked()
  await row("Work").getByRole("button", { name: "Edit", exact: true }).click()
  await expect(url).toHaveValue("https://acme.test/v1")
  await expect(model).toHaveValue("example")
  await settings.getByRole("button", { name: "Cancel", exact: true }).click()
  await group.getByRole("radio", { name: "Home", exact: true }).check()
  await expect(group.getByRole("radio", { name: "Home", exact: true })).toBeChecked()
  await row("Home").getByRole("button", { name: "Edit", exact: true }).click()
  await expect(url).toHaveValue("https://home.acme.test/v1")
  await expect(model).toHaveValue("home-model")
  await settings.getByRole("button", { name: "Cancel", exact: true }).click()

  for (const generation of [2, 3]) {
    await row("Home").getByRole("button", { name: "Delete", exact: true }).click()
    await page
      .getByRole("dialog", { name: "Remove Home?", exact: true })
      .getByRole("button", { name: "Delete", exact: true })
      .click()
    await expect(group.getByRole("radio", { name: "Home", exact: true })).toHaveCount(0)
    await expect(group.getByRole("radio", { name: "Work", exact: true })).toBeVisible()
    await settings.getByRole("button", { name: "Add connection", exact: true }).click()
    await account.fill("Home")
    await key.fill("home-test-key")
    await settings.getByRole("button", { name: "Fetch models", exact: true }).click()
    const fetched = page.getByRole("dialog", { name: "Fetched models", exact: true })
    await expect(fetched.getByRole("checkbox", { name: "home-model", exact: true })).toBeEnabled()
    await fetched.getByRole("checkbox", { name: "home-model", exact: true }).check()
    await fetched.getByRole("button", { name: "Add selected", exact: true }).click()
    await expect(model).toHaveValue("home-model")
    await settings.getByRole("button", { name: "Fetch models", exact: true }).click()
    await expect(fetched.getByRole("checkbox", { name: "home-model Already added", exact: true })).toBeDisabled()
    await fetched.getByRole("button", { name: "Cancel", exact: true }).click()
    await settings.getByRole("button", { name: "Add", exact: true }).click()
    await expect(group.getByRole("radio", { name: "Home", exact: true })).toBeChecked()
    await expect(group.getByRole("radio", { name: "Work", exact: true })).toHaveCount(1)
    await row("Home").getByRole("button", { name: "Edit", exact: true }).click()
    await expect(model).toHaveCount(1)
    await expect(model).toHaveValue("home-model")
    await settings.getByRole("button", { name: "Cancel", exact: true }).click()
    expect(patches).toContainEqual(
      expect.objectContaining({
        experimental: expect.objectContaining({
          model_credential: `cred_home_${generation}`,
          model_list: { acme: expect.objectContaining({ "home-model": expect.anything() }) },
        }),
      }),
    )
    await row("Work").getByRole("button", { name: "Edit", exact: true }).click()
    await expect(model).toHaveValue("example")
    await settings.getByRole("button", { name: "Cancel", exact: true }).click()
  }
})

test("deleting configured models without a managed credential permits adding the last model again", async ({
  page,
}) => {
  const patches: unknown[] = []
  const verified: unknown[] = []

  page.on("request", (request) => {
    if (request.method() === "PATCH" && new URL(request.url()).pathname === "/api/experimental/config")
      patches.push(request.postDataJSON())
  })
  await mockWorkspace(page, {
    name: "DeleteConnectionModels",
    provider: {
      all: [{ id: "acme", name: "Acme", models: {} }],
      connected: ["acme"],
      default: {},
    },
    // An environment-only integration has no connectable method and no credential, so its detail keeps the model
    // manager instead of the connection list.
    integrations: () => [
      {
        id: "acme",
        name: "Acme",
        methods: [{ type: "env", names: ["ACME_API_KEY"] }],
        connections: [{ type: "env", name: "ACME_API_KEY" }],
      },
    ],
    configEntries: [
      {
        type: "document",
        path: "/home/test/.blackbean/opencode.jsonc",
        info: {
          providers: {
            acme: {
              name: "Acme",
              package: "@ai-sdk/openai-compatible",
              settings: { baseURL: "https://acme.test/v1" },
              models: {
                alpha: { name: "Alpha", limit: { context: 64000, output: 4096 } },
                beta: { name: "Beta", limit: { context: 128000, output: 8192 } },
              },
            },
          },
          experimental: {
            model_list: {
              acme: {
                alpha: { visible: true, parameters: { context: 200000 } },
                beta: { visible: true, parameters: { context: 256000 } },
              },
            },
          },
        },
      },
      { type: "directory", path: "/home/test/.blackbean", experimental: { global: true } },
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
  await settings.getByRole("button", { name: /Acme/ }).click()
  const alpha = settings.locator(".settings-provider-row").filter({ hasText: "Alpha" })
  const beta = settings.locator(".settings-provider-row").filter({ hasText: "Beta" })
  await expect(alpha.getByRole("switch", { name: "Alpha", exact: true })).toBeChecked()
  await expect(beta.getByRole("switch", { name: "Beta", exact: true })).toBeChecked()
  await alpha.getByRole("button", { name: "Delete", exact: true }).click()
  const confirm = page.getByRole("dialog", { name: "Delete Alpha?", exact: true })

  await expect(confirm).toBeVisible()
  await confirm.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(confirm).toBeHidden()
  await expect(alpha.getByRole("button", { name: "Delete", exact: true })).toBeVisible()
  expect(patches).toEqual([])
  await alpha.getByRole("button", { name: "Delete", exact: true }).click()

  const deleted = page.waitForRequest(
    (request) => request.method() === "PATCH" && new URL(request.url()).pathname === "/api/experimental/config",
  )

  await confirm.getByRole("button", { name: "Delete", exact: true }).click()
  expect((await deleted).postDataJSON()).toMatchObject({
    experimental: { model_list: { acme: { alpha: null } } },
  })
  await expect(alpha).toHaveCount(0)
  await expect(beta.getByRole("switch", { name: "Beta", exact: true })).toBeChecked()
  await expect(beta).toContainText("Max context 256000")
  await beta.getByRole("button", { name: "Delete", exact: true }).click()
  const last = page.getByRole("dialog", { name: "Delete Beta?", exact: true })

  const deletedLast = page.waitForRequest(
    (request) => request.method() === "PATCH" && new URL(request.url()).pathname === "/api/experimental/config",
  )

  await last.getByRole("button", { name: "Delete", exact: true }).click()
  expect((await deletedLast).postDataJSON()).toMatchObject({
    experimental: { model_list: { acme: { beta: null } } },
  })
  await expect(beta).toHaveCount(0)
  await expect(settings.getByRole("heading", { name: "Acme", exact: true })).toBeVisible()
  await expect(settings.getByText("Models are provided by the environment.", { exact: true })).toBeVisible()
  await settings.getByRole("button", { name: "Add model", exact: true }).click()
  await settings.getByPlaceholder("Model ID", { exact: true }).fill("alpha")

  const readded = page.waitForRequest(
    (request) => request.method() === "PATCH" && new URL(request.url()).pathname === "/api/experimental/config",
  )

  await settings.getByRole("button", { name: "Save", exact: true }).click()
  expect((await readded).postDataJSON()).toMatchObject({
    experimental: { model_list: { acme: { alpha: { visible: true } } } },
  })
  expect(verified).toEqual([])
  await expect(settings.getByRole("switch", { name: "alpha", exact: true })).toBeChecked()
  await expect(settings.getByRole("switch", { name: "Beta", exact: true })).toHaveCount(0)
  await expect(settings.getByRole("heading", { name: "Acme", exact: true })).toBeVisible()
  await page.keyboard.press("Escape")
  await page.locator('[data-action="composer-model"]').click()
  const picker = page.getByRole("dialog", { name: "Select model", exact: true })

  await picker.getByRole("option", { name: /Acme.*1 model/ }).click()
  await expect(picker.getByRole("option", { name: /alpha/ })).toBeVisible()
})

test("adding a preset subscription starts the selected sign-in with its account name and can be cancelled", async ({
  page,
}) => {
  const attempts: unknown[] = []
  const cancelled: string[] = []

  await mockWorkspace(page, {
    name: "PresetAdditionalSubscription",
    provider: {
      all: [{ id: "github-copilot", name: "GitHub Copilot", models: { example: { id: "example", name: "Example" } } }],
      connected: ["github-copilot"],
      default: { providerID: "github-copilot", modelID: "example" },
    },
    integrations: [
      {
        id: "github-copilot",
        name: "GitHub Copilot",
        methods: [
          { type: "key", label: "API key" },
          { id: "device", type: "oauth", label: "GitHub" },
        ],
        connections: [{ type: "credential", id: "cred_work", label: "Work", method: "oauth" }],
      },
    ],
    onIntegrationOAuth: (input) => {
      attempts.push(input)

      return { url: "https://auth.example.test/device?user_code=GH12-3456" }
    },
    onIntegrationOAuthCancel: (id) => cancelled.push(id),
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable({ timeout: APP_READY_TIMEOUT })
  await page.keyboard.press("Control+,")
  const settings = page.getByTestId("settings-screen")

  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()
  await settings.getByRole("button", { name: /GitHub Copilot/ }).click()
  const current = settings.getByRole("radio", { name: "Work", exact: true })
  await expect(current).toBeChecked()
  await settings.getByRole("button", { name: "Add connection", exact: true }).click()
  await expect(settings.getByRole("heading", { name: "Add connection", exact: true })).toBeVisible()
  await expect(settings.getByLabel("Model ID", { exact: true })).toHaveValue("")
  await expect(settings.getByRole("heading", { name: "Add provider", exact: true })).toHaveCount(0)
  await expect(settings.getByLabel("Name", { exact: true })).toHaveValue("GitHub Copilot")
  await settings.getByLabel("Name", { exact: true }).fill("Personal")
  await settings.getByRole("button", { name: "GitHub", exact: true }).click()
  await expect(settings.getByLabel("Confirmation code", { exact: true })).toHaveValue("GH12-3456")
  await expect
    .poll(() => attempts)
    .toEqual([
      expect.objectContaining({
        integrationID: "github-copilot",
        body: expect.objectContaining({ label: "Personal", methodID: "device" }),
      }),
    ])
  await settings.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect.poll(() => cancelled).toEqual(["con_mock_1"])
  await expect(settings.getByRole("heading", { name: "GitHub Copilot", exact: true })).toBeVisible()
  await expect(current).toBeChecked()
})

test("provider detail shows the connection list for a free provider and switches managed connections", async ({
  page,
}) => {
  const state = { active: "cred_work" }
  await mockWorkspace(page, {
    name: "DetailConnections",
    provider: {
      all: [
        { id: "freeprov", name: "FreeProv", models: { free: { id: "free", name: "Free" } } },
        { id: "openai", name: "OpenAI", models: { example: { id: "example", name: "Example" } } },
      ],
      connected: ["freeprov", "openai"],
      default: { providerID: "openai", modelID: "example" },
    },
    integrations: () => [
      { id: "freeprov", name: "FreeProv", methods: [{ type: "key", label: "API key" }], connections: [] },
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
  await settings.getByRole("button", { name: /FreeProv/ }).click()

  // A connectable provider shows the connection list even with no connections: the empty list and the add entry,
  // never the old default-connection dropdown or the per-provider model manager.
  await expect(settings.getByRole("heading", { name: "FreeProv", exact: true })).toBeVisible()
  await expect(settings.getByRole("button", { name: "Add connection", exact: true })).toBeVisible()
  await expect(settings.getByText("No connections yet", { exact: true })).toBeVisible()
  await expect(settings.getByRole("button", { name: "Current connection" })).toHaveCount(0)
  await expect(settings.getByRole("button", { name: "Add model", exact: true })).toHaveCount(0)
  await settings.getByRole("button", { name: "All providers", exact: true }).click()
  await settings.getByRole("button", { name: /OpenAI/ }).click()
  const accounts = settings.getByRole("radiogroup", { name: "OpenAI", exact: true })
  await expect(accounts.getByRole("radio", { name: "Work", exact: true })).toBeChecked()
  await accounts.getByRole("radio", { name: "Home", exact: true }).check()
  await expect(accounts.getByRole("radio", { name: "Home", exact: true })).toBeChecked()
  await expect(settings.getByRole("button", { name: "Add model", exact: true })).toHaveCount(0)
})

test("fetching models marks saved models including hidden ones without selecting catalog-only models", async ({
  page,
}) => {
  const discovery: Discovery = { models: undefined }
  const discoveries: unknown[] = []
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
    modelDiscovery: () => discovery.models,
    onModelDiscover: (input) => discoveries.push(input),
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable({ timeout: APP_READY_TIMEOUT })
  await page.keyboard.press("Control+,")
  const settings = page.getByTestId("settings-screen")
  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()
  await settings.getByRole("button", { name: /OpenAI/ }).click()
  // The model list and its fetch action open from the connection list's bottom entry.
  await settings.getByRole("button", { name: "Manage models", exact: true }).click()
  const models = page.getByRole("dialog", { name: "OpenAI", exact: true })
  await models.getByRole("button", { name: "Fetch models" }).click()
  const fetched = page.getByRole("dialog", { name: "Fetched models", exact: true })
  await expect(fetched.getByRole("alert")).toBeVisible()
  discovery.models = []
  await fetched.getByRole("button", { name: "Fetch models", exact: true }).click()
  await expect(fetched.getByText("No model results", { exact: true })).toBeVisible()
  discovery.models = [{ id: "saved" }, { id: "hidden" }, { id: "catalog" }, { id: "new" }]
  await fetched.getByRole("button", { name: "Fetch models", exact: true }).click()
  await expect(fetched.getByRole("checkbox", { name: "new", exact: true })).toBeVisible()
  expect(discoveries).toHaveLength(3)

  for (const id of ["saved", "hidden"]) {
    await expect(fetched.getByRole("checkbox", { name: `${id} Already added`, exact: true })).toBeChecked()
    await expect(fetched.getByRole("checkbox", { name: `${id} Already added`, exact: true })).toBeDisabled()
  }

  await expect(fetched.getByRole("checkbox", { name: "catalog", exact: true })).not.toBeChecked()
  await expect(fetched.getByRole("checkbox", { name: "new", exact: true })).not.toBeChecked()
  await fetched.getByRole("checkbox", { name: "new", exact: true }).check()
  await fetched.getByRole("button", { name: "Add selected", exact: true }).click()
  await expect(fetched).toBeHidden()
})

test("google account keeps its endpoint choice after saving a model", async ({ page }) => {
  await mockWorkspace(page, {
    name: "GoogleSavedEndpoint",
    provider: { all: [{ id: "google", name: "Google", models: {} }], connected: ["google"] },
    integrations: [
      {
        id: "google",
        name: "Google",
        methods: [{ type: "key", label: "API key" }],
        connections: [{ type: "credential", id: "cred_google", label: "Google work", method: "key" }],
      },
    ],
    configEntries: [
      {
        type: "document",
        path: "/home/test/.blackbean/opencode.jsonc",
        info: {
          providers: { google: { settings: { baseURL: "https://proxy.example/v1beta" } } },
          experimental: {
            connection_models: {
              cred_google: {
                google: {
                  base_url: "https://proxy.example/v1beta",
                  list: { gemini: { visible: true } },
                  models: { gemini: { limit: { context: 32000 } } },
                },
              },
            },
          },
        },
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
  await settings.getByRole("button", { name: /Google/ }).click()
  const group = settings.getByRole("radiogroup", { name: "google", exact: true })

  const row = group
    .locator(".settings-provider-account-row")
    .filter({ has: page.getByRole("radio", { name: "Google work", exact: true }) })

  await row.getByRole("button", { name: "Edit", exact: true }).click()
  const endpoint = settings.getByRole("group", { name: "Request URL", exact: true }).getByRole("button")
  await expect(endpoint).toContainText("Custom request URL")
  await expect(settings.getByRole("textbox", { name: "Request URL", exact: true })).toHaveValue(
    "https://proxy.example/v1beta",
  )
  await settings.getByRole("textbox", { name: "Max context for model gemini", exact: true }).fill("64000")

  const saved = page.waitForRequest(
    (request) => request.method() === "PATCH" && new URL(request.url()).pathname === "/api/experimental/config",
  )

  await settings.getByRole("button", { name: "Save", exact: true }).click()
  expect((await saved).postDataJSON()).toMatchObject({ providers: { google: { package: "@ai-sdk/google" } } })
  await expect(group.getByRole("radio", { name: "Google work", exact: true })).toBeVisible()
  await row.getByRole("button", { name: "Edit", exact: true }).click()
  await expect(endpoint).toContainText("Custom request URL")
  await expect(settings.getByRole("textbox", { name: "Request URL", exact: true })).toHaveValue(
    "https://proxy.example/v1beta",
  )
  await expect(settings.getByRole("textbox", { name: "Max context for model gemini", exact: true })).toHaveValue(
    "64000",
  )
})

test("model library saves fetched and manual models without inference verification", async ({ page }) => {
  const verified: unknown[] = []
  await mockWorkspace(page, {
    name: "LibraryNoVerification",
    provider: configurable("existing", "Existing"),
    modelDiscovery: [{ id: "fetched" }],
    onModelVerify: (input) => {
      verified.push(input)

      return "authentication"
    },
    configEntries: [
      { type: "document", path: "/home/test/.blackbean/opencode.jsonc", info: {} },
      { type: "directory", path: "/home/test/.blackbean", experimental: { global: true } },
    ],
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable({ timeout: APP_READY_TIMEOUT })
  await page.keyboard.press("Control+,")
  const settings = page.getByTestId("settings-screen")
  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()
  await settings.getByRole("button", { name: /Alpha/ }).click()
  await settings.getByRole("button", { name: "Manage models", exact: true }).click()
  const models = page.getByRole("dialog", { name: "Alpha", exact: true })
  await models.getByRole("button", { name: "Fetch models", exact: true }).click()
  const fetched = page.getByRole("dialog", { name: "Fetched models", exact: true })
  await fetched.getByRole("checkbox", { name: "fetched", exact: true }).check()
  await fetched.getByRole("button", { name: "Add selected", exact: true }).click()
  await expect(fetched).toBeHidden()
  await expect(models.getByRole("switch", { name: "fetched", exact: true })).toBeChecked()
  await models.getByRole("button", { name: "Add model", exact: true }).click()
  await models.getByPlaceholder("Model ID", { exact: true }).fill("manual")
  await models.getByRole("button", { name: "Save", exact: true }).click()
  await expect(models.getByRole("switch", { name: "manual", exact: true })).toBeChecked()
  expect(verified).toEqual([])
})

test("OAuth accounts show their own model defaults and saved edits", async ({ page }) => {
  const verified: unknown[] = []
  const variants = { low: {}, medium: {}, high: {}, xhigh: {}, max: {} }

  const models = Object.fromEntries(["astra", "luna", "sol", "terra"].map((id) => [id, {
    id, name: id, limit: { context: id === "sol" || id === "terra" ? 628000 : 400000 }, variants,
  }]))

  await mockWorkspace(page, {
    name: "OAuthModelDefaults",
    provider: { all: [{ id: "openai", name: "OpenAI", models }], connected: ["openai"], default: { providerID: "openai", modelID: "sol" } },
    integrations: [{ id: "openai", name: "OpenAI", methods: [{ type: "oauth", label: "OAuth" }], connections: [
      { type: "credential", id: "cred_zoey", label: "Zoey", method: "oauth" },
      { type: "credential", id: "cred_other", label: "Other", method: "oauth" },
    ] }],
    modelSuggestions: [{ id: "sol", context: 400000, levels: ["low"] }],
    onModelVerify: (input) => {
      verified.push(input)

      return "ok"
    },
    configEntries: [{ type: "document", path: "/home/test/.blackbean/opencode.jsonc", info: { experimental: { connection_models: {
      cred_zoey: { openai: { list: { astra: { visible: true }, luna: { visible: true }, sol: { visible: true }, terra: { visible: true } } } },
      cred_other: { openai: { list: { sol: { visible: true } }, models: { sol: { limit: { context: 123000 } } } } },
    } } } }, { type: "directory", path: "/home/test/.blackbean", experimental: { global: true } }],
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable({ timeout: APP_READY_TIMEOUT })
  await page.keyboard.press("Control+,")
  const settings = page.getByTestId("settings-screen")
  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()
  await settings.getByRole("button", { name: /OpenAI/ }).click()
  await settings.getByRole("button", { name: "Manage models", exact: true }).click()
  const manage = page.getByRole("dialog", { name: "OpenAI", exact: true })
  await expect(manage.locator(".settings-provider-row").filter({ hasText: "sol" })).toContainText("628000")
  await expect(manage.locator(".settings-provider-row").filter({ hasText: "astra" })).toContainText("400000")
  await page.keyboard.press("Escape")
  await expect(manage).toBeHidden()
  const group = settings.getByRole("radiogroup", { name: "OpenAI", exact: true })
  const row = (name: string) => group.locator(".settings-provider-account-row").filter({ has: page.getByRole("radio", { name, exact: true }) })
  await row("Zoey").getByRole("button", { name: "Edit", exact: true }).click()

  for (const id of ["astra", "luna", "sol", "terra"]) {
    await expect(settings.getByRole("textbox", { name: `Max context for model ${id}`, exact: true })).toHaveValue(id === "sol" || id === "terra" ? "628000" : "400000")
    const thinking = settings.getByRole("group", { name: `Thinking strength for model ${id}`, exact: true })

    for (const level of ["Low", "Medium", "High", "Extra high", "Max"]) await expect(thinking.getByRole("checkbox", { name: level, exact: true })).toBeChecked()
  }

  await settings.getByRole("textbox", { name: "Max context for model sol", exact: true }).fill("500000")
  await settings.getByRole("group", { name: "Thinking strength for model sol", exact: true }).getByRole("checkbox", { name: "High", exact: true }).uncheck()
  await settings.getByRole("button", { name: "Save", exact: true }).click()
  await row("Zoey").getByRole("button", { name: "Edit", exact: true }).click()
  await expect(settings.getByRole("textbox", { name: "Max context for model sol", exact: true })).toHaveValue("500000")
  await expect(settings.getByRole("group", { name: "Thinking strength for model sol", exact: true }).getByRole("checkbox", { name: "High", exact: true })).not.toBeChecked()
  await settings.getByRole("button", { name: "Cancel", exact: true }).click()
  await settings.getByRole("button", { name: "Manage models", exact: true }).click()
  await expect(manage.locator(".settings-provider-row").filter({ hasText: "sol" })).toContainText("500000")
  await page.keyboard.press("Escape")
  await expect(manage).toBeHidden()
  await row("Other").getByRole("button", { name: "Edit", exact: true }).click()
  await expect(settings.getByRole("textbox", { name: "Max context for model sol", exact: true })).toHaveValue("123000")
  await settings.getByRole("button", { name: "Cancel", exact: true }).click()
  await settings.getByRole("button", { name: "Close", exact: true }).click()
  await page.locator('[data-action="composer-model"]').click()
  const picker = page.getByRole("dialog", { name: "Select model", exact: true })
  await picker.getByRole("button", { name: "Manage added providers", exact: true }).click()
  const providers = page.getByRole("dialog", { name: "Manage added providers", exact: true })
  await providers.getByRole("button", { name: "OpenAI", exact: true }).click()
  await providers.getByRole("button", { name: "Zoey options", exact: true }).click()
  await page.getByRole("menuitem", { name: "Edit", exact: true }).click()
  const edit = page.getByRole("dialog").last()
  await expect(edit.getByRole("textbox", { name: "Max context for model astra", exact: true })).toHaveValue("400000")
  await expect(edit.getByRole("textbox", { name: "Max context for model terra", exact: true })).toHaveValue("628000")
  await expect(edit.getByRole("textbox", { name: "Max context for model sol", exact: true })).toHaveValue("500000")

  for (const level of ["Low", "Medium", "High", "Extra high", "Max"]) {
    await expect(edit.getByRole("group", { name: "Thinking strength for model terra", exact: true }).getByRole("checkbox", { name: level, exact: true })).toBeChecked()
  }

  await edit.getByRole("textbox", { name: "Max context for model terra", exact: true }).fill("600000")
  await edit.getByRole("button", { name: "Save", exact: true }).click()
  await providers.getByRole("button", { name: "Zoey options", exact: true }).click()
  await page.getByRole("menuitem", { name: "Edit", exact: true }).click()
  await expect(page.getByRole("dialog").last().getByRole("textbox", { name: "Max context for model terra", exact: true })).toHaveValue("600000")
  await page.getByRole("dialog").last().getByRole("button", { name: "Cancel", exact: true }).click()
  await page.keyboard.press("Escape")
  await page.keyboard.press("Escape")
  await picker.getByRole("button", { name: "Close", exact: true }).click()
  await expect(picker).toBeHidden()
  await page.keyboard.press("Control+,")
  await expect(settings).toBeVisible()
  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()
  await settings.getByRole("button", { name: /OpenAI/ }).click()
  await row("Zoey").getByRole("button", { name: "Edit", exact: true }).click()
  await expect(settings.getByRole("textbox", { name: "Max context for model terra", exact: true })).toHaveValue("600000")
  expect(verified).toEqual([])
})

test("single gateway connection can correct its protocol and address", async ({ page }) => {
  const verified: unknown[] = []
  const updates: unknown[] = []
  await mockWorkspace(page, {
    name: "GatewayProtocolCorrection",
    provider: { all: [{ id: "gateway", name: "Gateway", models: { model: { id: "model", name: "Model" } } }], connected: ["gateway"] },
    integrations: [{ id: "gateway", name: "Gateway", methods: [{ type: "key", label: "API key" }], connections: [{ type: "credential", id: "cred_gateway", label: "Gateway key", method: "key" }] }],
    configEntries: [
      { type: "document", path: "/home/test/.blackbean/opencode.jsonc", info: { providers: { gateway: { name: "Gateway", package: "@ai-sdk/anthropic", settings: { baseURL: "http://127.0.0.1:8788" }, models: { model: { limit: { context: 64000 }, capabilities: { reasoning: { supported: true, effort: ["high"] } } } } } }, experimental: { connection_models: { cred_gateway: { gateway: { base_url: "http://127.0.0.1:8788", list: { model: { visible: true } }, models: { model: { limit: { context: 64000 }, capabilities: { reasoning: { supported: true, effort: ["high"] } } } } } } } } } },
      { type: "directory", path: "/home/test/.blackbean", experimental: { global: true } },
    ],
    onModelVerify: (input) => {
      verified.push(input)

      return "ok"
    },
    onCredentialUpdate: (id, body) => updates.push({ id, body }),
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable({ timeout: APP_READY_TIMEOUT })
  await page.keyboard.press("Control+,")
  const settings = page.getByTestId("settings-screen")
  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()
  await settings.getByRole("button", { name: /Gateway/ }).click()
  const group = settings.getByRole("radiogroup", { name: "Gateway", exact: true })
  const row = group.locator(".settings-provider-account-row").filter({ has: page.getByRole("radio", { name: "Gateway key", exact: true }) })
  await row.getByRole("button", { name: "Edit", exact: true }).click()
  await settings.getByRole("group", { name: "Protocol type", exact: true }).getByRole("button").click()
  await page.getByRole("option", { name: "OpenAI Chat Completions", exact: true }).click()
  await settings.getByLabel("Request URL", { exact: true }).fill("http://127.0.0.1:8788/v1")
  await settings.getByLabel("API key", { exact: true }).fill("fake-key")
  const saved = page.waitForRequest((request) => request.method() === "PATCH" && new URL(request.url()).pathname === "/api/experimental/config")
  await settings.getByRole("button", { name: "Save", exact: true }).click()
  expect((await saved).postDataJSON()).toMatchObject({ providers: { gateway: { package: "@ai-sdk/openai-compatible" } } })
  await row.getByRole("button", { name: "Edit", exact: true }).click()
  await expect(settings.getByLabel("Request URL", { exact: true })).toHaveValue("http://127.0.0.1:8788/v1")
  await expect(settings.getByRole("group", { name: "Protocol type", exact: true }).getByRole("button")).toContainText("OpenAI Chat Completions")
  await expect(settings.getByRole("textbox", { name: "Max context for model model", exact: true })).toHaveValue("64000")
  await expect(settings.getByRole("group", { name: "Thinking strength for model model", exact: true }).getByRole("checkbox", { name: "High", exact: true })).toBeChecked()
  expect(verified).toEqual([])
})

test("built-in connection model settings survive save and reopening", async ({ page }) => {
  await mockWorkspace(page, {
    name: "BuiltinConnectionSettings",
    provider: {
      all: [{ id: "openai", name: "OpenAI", models: {} }],
      connected: ["openai"],
      default: { providerID: "openai", modelID: "shared" },
    },
    integrations: [
      {
        id: "openai",
        name: "OpenAI",
        methods: [{ type: "key", label: "API key" }],
        connections: [{ type: "credential", id: "cred_work", label: "Work", method: "key" }],
      },
    ],
    configEntries: [
      {
        type: "document",
        path: "/home/test/.blackbean/opencode.jsonc",
        info: {
          experimental: {
            connection_models: {
              cred_work: {
                openai: {
                  list: { shared: { visible: true } },
                  models: {
                    shared: {
                      limit: { context: 32000 },
                      capabilities: { reasoning: { supported: true, effort: ["low"] } },
                    },
                  },
                },
              },
            },
          },
        },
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
  await settings.getByRole("button", { name: /OpenAI/ }).click()
  const group = settings.getByRole("radiogroup", { name: "OpenAI", exact: true })

  const row = group
    .locator(".settings-provider-account-row")
    .filter({ has: page.getByRole("radio", { name: "Work", exact: true }) })

  await row.getByRole("button", { name: "Edit", exact: true }).click()
  const context = settings.getByRole("textbox", { name: "Max context for model shared", exact: true })
  const thinking = settings.getByRole("group", { name: "Thinking strength for model shared", exact: true })
  await expect(context).toHaveValue("32000")
  await expect(thinking.getByRole("checkbox", { name: "Low", exact: true })).toBeChecked()
  await context.fill("64000")
  await thinking.getByRole("checkbox", { name: "High", exact: true }).check()
  await settings.getByRole("button", { name: "Save", exact: true }).click()
  await expect(group.getByRole("radio", { name: "Work", exact: true })).toBeVisible()
  await row.getByRole("button", { name: "Edit", exact: true }).click()
  await expect(context).toHaveValue("64000")
  await expect(thinking.getByRole("checkbox", { name: "Low", exact: true })).toBeChecked()
  await expect(thinking.getByRole("checkbox", { name: "High", exact: true })).toBeChecked()
})

test("edits an inactive connection in place and confirms removal through the last connection", async ({ page }) => {
  const removed: string[] = []
  const state = { active: "cred_work", home: "Home", removed }
  const updates: { id: string; body: { label?: string; experimental?: { key: string; baseURL?: string } } }[] = []
  await mockWorkspace(page, {
    name: "EditInactiveProviderConnection",
    modelDiscovery: [{ id: "old-model" }, { id: "new-model" }],
    provider: {
      all: [{ id: "acme", name: "Acme", models: {} }],
      connected: ["acme"],
      default: { providerID: "acme", modelID: "work-model" },
    },
    integrations: () => [
      {
        id: "acme",
        name: "Acme",
        methods: [{ type: "key", label: "API key" }],
        connections: [
          { type: "credential" as const, id: "cred_work", label: "Work", method: "key" as const },
          { type: "credential" as const, id: "cred_home", label: state.home, method: "key" as const },
        ]
          .filter((item) => !state.removed.includes(item.id))
          .toSorted((a, b) => Number(b.id === state.active) - Number(a.id === state.active)),
      },
    ],
    configEntries: [
      {
        type: "document",
        path: "/home/test/.blackbean/opencode.jsonc",
        info: {
          providers: {
            acme: {
              name: "Acme",
              package: "@ai-sdk/openai-compatible",
              settings: { baseURL: "https://work.test/v1" },
              models: { "old-model": { name: "Old model", limit: { context: 32000 } } },
            },
          },
          experimental: {
            model_list: { acme: { "old-model": { visible: true } } },
            connection_models: {
              cred_work: {
                acme: {
                  base_url: "https://work.test/v1",
                  list: { "work-model": { visible: true } },
                  models: { "work-model": { limit: { context: 32768 }, capabilities: { reasoning: { supported: true, effort: ["high"] } } } },
                },
              },
              cred_home: {
                acme: {
                  base_url: "https://home.test/v1",
                  list: { "home-model": { visible: true } },
                  models: { "home-model": { limit: { context: 16384 }, capabilities: { reasoning: { supported: true, effort: ["low"] } } } },
                },
              },
            },
          },
        },
      },
      { type: "directory", path: "/home/test/.blackbean", experimental: { global: true } },
    ],
    onCredentialActivate: (id) => {
      state.active = id
    },
    onCredentialUpdate: (id, body) => {
      updates.push({ id, body })

      if (id === "cred_home" && body.label) state.home = body.label
    },
    onCredentialRemove: (id) => {
      state.removed.push(id)
    },
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable({ timeout: APP_READY_TIMEOUT })
  await page.keyboard.press("Control+,")
  const settings = page.getByTestId("settings-screen")
  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()
  await settings.getByRole("button", { name: /Acme/ }).click()
  const group = settings.getByRole("radiogroup", { name: "Acme", exact: true })

  const row = (name: string) =>
    group.locator(".settings-provider-account-row").filter({ has: page.getByRole("radio", { name, exact: true }) })

  await expect(group.getByRole("radio", { name: "Work", exact: true })).toBeChecked()
  await expect(group.getByRole("radio", { name: "Home", exact: true })).not.toBeChecked()
  await row("Home").getByRole("button", { name: "Edit", exact: true }).click()
  const name = settings.getByLabel("Name", { exact: true })
  const key = settings.getByLabel("API key", { exact: true })
  const url = settings.getByLabel("Request URL", { exact: true })
  await expect(name).toHaveValue("Home")
  await expect(key).toHaveValue("")
  await expect(url).toHaveValue("https://home.test/v1")
  await expect(settings.getByLabel("Model ID", { exact: true })).toHaveValue("home-model")
  await expect(settings.getByRole("textbox", { name: "Max context for model home-model", exact: true })).toHaveValue(
    "16384",
  )
  await expect(settings.getByRole("group", { name: "Thinking strength for model home-model" }).getByRole("checkbox", { name: "Low", exact: true })).toBeChecked()
  await name.fill("Discarded")
  await settings.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(group.getByRole("radio", { name: "Home", exact: true })).toBeVisible()
  expect(updates).toEqual([])
  await row("Home").getByRole("button", { name: "Edit", exact: true }).click()
  await name.fill("Home edited")
  await settings.getByRole("textbox", { name: "Max context for model home-model", exact: true }).fill("65536")
  await settings.getByRole("button", { name: "Save", exact: true }).click()
  await expect(group.getByRole("radio", { name: "Home edited", exact: true })).toBeVisible()
  await expect(group.getByRole("radio", { name: "Work", exact: true })).toBeChecked()
  expect(updates).toEqual([{ id: "cred_home", body: { label: "Home edited" } }])
  await group.getByRole("radio", { name: "Home edited", exact: true }).check()
  await expect(group.getByRole("radio", { name: "Home edited", exact: true })).toBeChecked()
  await row("Home edited").getByRole("button", { name: "Edit", exact: true }).click()
  await expect(url).toHaveValue("https://home.test/v1")
  await expect(settings.getByLabel("Model ID", { exact: true })).toHaveValue("home-model")
  await expect(settings.getByRole("textbox", { name: "Max context for model home-model", exact: true })).toHaveValue(
    "65536",
  )
  await expect(settings.getByRole("group", { name: "Thinking strength for model home-model" }).getByRole("checkbox", { name: "Low", exact: true })).toBeChecked()
  await url.fill("https://home-new.test/v1")
  await key.fill("replacement-test-key")
  await settings.getByRole("button", { name: "Save", exact: true }).click()
  await expect(group.getByRole("radio", { name: "Home edited", exact: true })).toBeChecked()
  expect(updates).toContainEqual({
    id: "cred_home",
    body: expect.objectContaining({
      experimental: { key: "replacement-test-key", baseURL: "https://home-new.test/v1" },
    }),
  })
  await group.getByRole("radio", { name: "Work", exact: true }).check()
  await expect(group.getByRole("radio", { name: "Work", exact: true })).toBeChecked()
  await row("Work").getByRole("button", { name: "Edit", exact: true }).click()
  await expect(url).toHaveValue("https://work.test/v1")
  await expect(settings.getByLabel("Model ID", { exact: true })).toHaveValue("work-model")
  await expect(settings.getByRole("textbox", { name: "Max context for model work-model", exact: true })).toHaveValue(
    "32768",
  )
  await expect(settings.getByRole("group", { name: "Thinking strength for model work-model" }).getByRole("checkbox", { name: "High", exact: true })).toBeChecked()
  await settings.getByRole("button", { name: "Cancel", exact: true }).click()
  await row("Home edited").getByRole("button", { name: "Delete", exact: true }).click()
  const confirm = page.getByRole("dialog", { name: "Remove Home edited?", exact: true })
  await confirm.getByRole("button", { name: "Cancel", exact: true }).click()
  expect(state.removed).toEqual([])
  await row("Home edited").getByRole("button", { name: "Delete", exact: true }).click()
  await confirm.getByRole("button", { name: "Delete", exact: true }).click()
  await expect(group.getByRole("radio", { name: "Home edited", exact: true })).toHaveCount(0)
  await row("Work").getByRole("button", { name: "Delete", exact: true }).click()
  await page
    .getByRole("dialog", { name: "Remove Work?", exact: true })
    .getByRole("button", { name: "Delete", exact: true })
    .click()
  await expect.poll(() => state.removed).toEqual(["cred_home", "cred_work"])
  await page.keyboard.press("Escape")
  await page.locator('[data-action="composer-model"]').click()
  const picker = page.getByRole("dialog", { name: "Select model", exact: true })
  await picker.getByRole("button", { name: "Add provider", exact: true }).click()
  const add = page.getByRole("dialog", { name: "Add provider", exact: true })
  await add.getByRole("button", { name: "Custom", exact: true }).click()
  await add.getByLabel("Name", { exact: true }).fill("Acme")
  await add.getByLabel("Request URL", { exact: true }).fill("https://work.test/v1")
  await add.getByLabel("API key", { exact: true }).fill("test-key")
  await add.getByRole("button", { name: "Fetch models", exact: true }).click()
  const fetched = page.getByRole("dialog", { name: "Fetched models", exact: true })
  await expect(fetched.getByRole("checkbox", { name: "old-model", exact: true })).toBeEnabled()
  await fetched.getByRole("checkbox", { name: "old-model", exact: true }).check()
  await fetched.getByRole("button", { name: "Add selected", exact: true }).click()
  await expect(add.getByLabel("Model ID", { exact: true })).toHaveValue("old-model")
  await add.getByRole("button", { name: "Fetch models", exact: true }).click()
  await expect(fetched.getByRole("checkbox", { name: "old-model Already added", exact: true })).toBeDisabled()
})

test("editing a connection shows no model visibility switch and keeps each model's saved visibility", async ({
  page,
}) => {
  await mockWorkspace(page, {
    name: "ConnectionModelVisibility",
    provider: {
      all: [{ id: "acme", name: "Acme", models: {} }],
      connected: ["acme"],
      default: { providerID: "acme", modelID: "work-model" },
    },
    integrations: () => [
      {
        id: "acme",
        name: "Acme",
        methods: [{ type: "key", label: "API key" }],
        connections: [{ type: "credential" as const, id: "cred_work", label: "Work", method: "key" as const }],
      },
    ],
    configEntries: [
      {
        type: "document",
        path: "/home/test/.blackbean/opencode.jsonc",
        info: {
          providers: {
            acme: {
              name: "Acme",
              package: "@ai-sdk/openai-compatible",
              settings: { baseURL: "https://work.test/v1" },
              models: {},
            },
          },
          experimental: {
            connection_models: {
              cred_work: {
                acme: {
                  base_url: "https://work.test/v1",
                  list: { "work-model": { visible: true }, "hidden-model": { visible: false } },
                  models: {
                    "work-model": { limit: { context: 32768 } },
                    "hidden-model": { limit: { context: 16384 } },
                  },
                },
              },
            },
          },
        },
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
  await settings.getByRole("button", { name: /Acme/ }).click()
  const group = settings.getByRole("radiogroup", { name: "Acme", exact: true })

  const work = group.locator(".settings-provider-account-row").filter({
    has: page.getByRole("radio", { name: "Work", exact: true }),
  })

  await work.getByRole("button", { name: "Edit", exact: true }).click()
  const models = settings.locator(".settings-custom-provider-model-row")

  await expect(models).toHaveCount(2)
  await expect(models.getByRole("switch")).toHaveCount(0)
  await expect(settings.getByRole("textbox", { name: "Max context for model hidden-model", exact: true })).toHaveValue(
    "16384",
  )

  const context = settings.getByRole("textbox", { name: "Max context for model work-model", exact: true })

  const saved = page.waitForRequest(
    (request) => request.method() === "PATCH" && new URL(request.url()).pathname === "/api/experimental/config",
  )

  await context.fill("65536")
  await settings.getByRole("button", { name: "Save", exact: true }).click()
  expect((await saved).postDataJSON()).toMatchObject({
    experimental: {
      model_list: {
        acme: {
          "work-model": { visible: true },
          "hidden-model": { visible: false },
        },
      },
    },
  })
})

test("subscription connection re-login replaces the credential and keeps its models", async ({ page }) => {
  const state = { signedIn: false, completed: false, removed: false }
  const patches: unknown[] = []
  const removals: string[] = []
  const signIns: unknown[] = []

  page.on("request", (request) => {
    const url = new URL(request.url())

    if (request.method() === "PATCH" && url.pathname === "/api/experimental/config")
      patches.push(request.postDataJSON())

    if (request.method() === "DELETE" && url.pathname.startsWith("/api/credential/")) removals.push(url.pathname)
  })

  await mockWorkspace(page, {
    name: "SubscriptionRelogin",
    provider: {
      all: [{ id: "acme", name: "Acme", models: { example: { id: "example", name: "Example Model" } } }],
      connected: ["acme"],
      default: {},
    },
    integrations: () => [
      {
        id: "acme",
        name: "Acme",
        methods: [{ id: "device", type: "oauth", label: "Sign in" }],
        connections: [
          // The sign-in's credential exists only once the server completed the attempt, like the real server.
          ...(state.completed ? [{ type: "credential", id: "cred_new", label: "Work", method: "oauth" }] : []),
          ...(state.removed ? [] : [{ type: "credential", id: "cred_old", label: "Work", method: "oauth" }]),
        ],
      },
    ],
    configEntries: [
      {
        type: "document",
        path: "/home/test/.blackbean/opencode.jsonc",
        info: {
          providers: {
            acme: {
              name: "Acme",
              package: "@ai-sdk/openai-compatible",
              settings: { baseURL: "https://acme.test/v1" },
              models: { example: { name: "Example", limit: { context: 64000 } } },
            },
          },
          experimental: {
            connection_models: {
              cred_old: {
                acme: {
                  base_url: "https://acme.test/v1",
                  list: { "work-model": { visible: true, parameters: { context: 32768 } } },
                  models: { "work-model": { name: "Work Model", limit: { context: 32768 } } },
                },
              },
            },
          },
        },
      },
      { type: "directory", path: "/home/test/.blackbean", experimental: { global: true } },
    ],
    // The old credential's refresh fails, so discovery names authentication; the replacement discovers normally.
    modelDiscoverFailure: (input) => (input.credentialID === "cred_old" ? { field: "authentication" } : undefined),
    modelDiscovery: [{ id: "example" }],
    onIntegrationOAuth: (input) => {
      signIns.push(input)

      return { url: "https://auth.example.test/device?user_code=ACME-1234" }
    },
    onIntegrationOAuthStatus: () => {
      if (!state.signedIn) return "pending"

      // The attempt completed on the server: the replacement credential exists.
      state.completed = true

      return "complete"
    },
    onCredentialRemove: () => {
      state.removed = true
    },
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable({ timeout: APP_READY_TIMEOUT })
  await page.keyboard.press("Control+,")
  const settings = page.getByTestId("settings-screen")
  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()
  await settings.getByRole("button", { name: /Acme/ }).click()

  const group = settings.getByRole("radiogroup", { name: "Acme", exact: true })

  const row = () =>
    group
      .locator(".settings-provider-account-row")
      .filter({ has: page.getByRole("radio", { name: "Work", exact: true }) })

  await expect(group.getByRole("radio", { name: "Work", exact: true })).toBeChecked()
  await row().getByRole("button", { name: "Edit", exact: true }).click()
  await expect(settings.getByLabel("Model ID", { exact: true })).toHaveValue("work-model")

  // Fetching fails on the expired credential: the model list stays closed and the failure names the reason,
  // offering a fresh sign-in because the connection is a subscription rather than a key.
  await settings.getByRole("button", { name: "Fetch models", exact: true }).click()
  await expect(page.getByRole("dialog", { name: "Fetched models" })).toHaveCount(0)

  const failed = page
    .locator('[data-testid^="toast-v2-"]')
    .filter({ hasText: "Authentication failed. Check the connection credentials." })

  await expect(failed).toBeVisible()
  const relogin = failed.getByRole("button", { name: "Re-login", exact: true })
  await expect(relogin).toBeVisible()

  // Re-login signs in through the provider's own sign-in UI, then hands the saved branch to the new credential.
  state.signedIn = true

  const takeover = page.waitForRequest(
    (request) => request.method() === "PATCH" && new URL(request.url()).pathname === "/api/experimental/config",
  )

  await relogin.click()

  const signedIn = page.getByRole("dialog", { name: "Re-login", exact: true })
  await expect(signedIn).toBeVisible()
  expect((await takeover).postDataJSON()).toMatchObject({
    providers: {
      acme: expect.objectContaining({
        models: { "work-model": expect.objectContaining({ name: "Work Model" }) },
      }),
    },
    experimental: {
      model_credential: "cred_new",
      model_base_url: "https://acme.test/v1",
      model_list: { acme: { "work-model": { visible: true, parameters: { context: 32768 } } } },
    },
  })
  await expect(signedIn).toBeHidden()
  await expect
    .poll(() => signIns)
    .toEqual([
      expect.objectContaining({
        integrationID: "acme",
        body: expect.objectContaining({ methodID: "device" }),
      }),
    ])

  // The replacement credential takes the old connection's name, and the old credential is removed.
  await expect.poll(() => removals).toEqual(["/api/credential/cred_old"])

  // The model fetch retries itself and its list opens with the models the fresh credential returns.
  const fetched = page.getByRole("dialog", { name: "Fetched models", exact: true })
  await expect(fetched.getByRole("checkbox", { name: "example", exact: true })).toBeVisible()
  await fetched.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(fetched).toBeHidden()

  // The connection list still holds one connection under the same name, and editing it reads the handed-over branch.
  await settings.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(group.getByRole("radio", { name: "Work", exact: true })).toBeChecked()
  await expect(group.locator(".settings-provider-account-row")).toHaveCount(1)
  await row().getByRole("button", { name: "Edit", exact: true }).click()
  await expect(settings.getByLabel("Model ID", { exact: true })).toHaveValue("work-model")
  await expect(settings.getByRole("slider", { name: "Max context for model work-model", exact: true })).toHaveAttribute(
    "aria-valuetext",
    "32768",
  )
  await settings.getByRole("button", { name: "Cancel", exact: true }).click()
})

test("a subscription connection with a working credential fetches its models without a fresh sign-in", async ({
  page,
}) => {
  const discoveries: unknown[] = []
  const signIns: unknown[] = []
  await mockWorkspace(page, {
    name: "SubscriptionDirectFetch",
    provider: {
      all: [{ id: "acme", name: "Acme", models: { example: { id: "example", name: "Example Model" } } }],
      connected: ["acme"],
      default: {},
    },
    integrations: [
      {
        id: "acme",
        name: "Acme",
        methods: [{ id: "device", type: "oauth", label: "Sign in" }],
        connections: [{ type: "credential", id: "cred_ok", label: "Work", method: "oauth" }],
      },
    ],
    configEntries: [
      {
        type: "document",
        path: "/home/test/.blackbean/opencode.jsonc",
        info: {
          providers: {
            acme: {
              name: "Acme",
              package: "@ai-sdk/openai-compatible",
              settings: { baseURL: "https://acme.test/v1" },
              models: { "work-model": { name: "Work Model", limit: { context: 64000 } } },
            },
          },
          experimental: {
            connection_models: {
              cred_ok: {
                acme: {
                  base_url: "https://acme.test/v1",
                  list: { "work-model": { visible: true } },
                  models: { "work-model": { name: "Work Model", limit: { context: 64000 } } },
                },
              },
            },
          },
        },
      },
      { type: "directory", path: "/home/test/.blackbean", experimental: { global: true } },
    ],
    modelDiscovery: [{ id: "example" }],
    onModelDiscover: (input) => discoveries.push(input),
    onIntegrationOAuth: (input) => {
      signIns.push(input)

      return { url: "https://auth.example.test/device?user_code=ACME-1234" }
    },
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable({ timeout: APP_READY_TIMEOUT })
  await page.keyboard.press("Control+,")
  const settings = page.getByTestId("settings-screen")
  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()
  await settings.getByRole("button", { name: /Acme/ }).click()
  await settings
    .getByRole("radiogroup", { name: "Acme", exact: true })
    .locator(".settings-provider-account-row")
    .filter({ has: page.getByRole("radio", { name: "Work", exact: true }) })
    .getByRole("button", { name: "Edit", exact: true })
    .click()
  await expect(settings.getByLabel("Model ID", { exact: true })).toHaveValue("work-model")

  // A working subscription credential resolves its token, so the list opens directly with no failure and no sign-in.
  await settings.getByRole("button", { name: "Fetch models", exact: true }).click()
  const fetched = page.getByRole("dialog", { name: "Fetched models", exact: true })
  await expect(fetched.getByRole("checkbox", { name: "example", exact: true })).toBeVisible()
  await expect(page.locator('[data-testid^="toast-v2-"]')).toHaveCount(0)
  expect(signIns).toEqual([])
  expect(discoveries).toEqual([expect.objectContaining({ providerID: "acme", credentialID: "cred_ok" })])
})

test("editing an environment-variable connection works from both settings and manage added providers", async ({
  page,
}) => {
  const discoveries: unknown[] = []
  const verified: unknown[] = []
  const keyConnects: unknown[] = []

  page.on("request", (request) => {
    const url = new URL(request.url())

    if (request.method() === "POST" && url.pathname.endsWith("/connect/key")) keyConnects.push(url.pathname)
  })

  await mockWorkspace(page, {
    name: "EnvConnectionEdit",
    provider: {
      all: [
        {
          id: "google",
          name: "Google",
          models: {
            "gemini-2.5-pro": { id: "gemini-2.5-pro", name: "Gemini 2.5 Pro", limit: { context: 400000 }, variants: { low: {}, high: {} } },
          },
        },
      ],
      connected: ["google"],
      default: { providerID: "google", modelID: "gemini-2.5-pro" },
    },
    integrations: [
      {
        id: "google",
        name: "Google",
        methods: [{ type: "key", label: "Gemini API key" }],
        connections: [{ type: "env", name: "GEMINI_API_KEY" }],
      },
    ],
    configEntries: [
      {
        type: "document",
        path: "/home/test/.blackbean/opencode.jsonc",
        info: {
          experimental: {
            model_list: {
              google: {
                "gemini-2.5-pro": { visible: true, parameters: { name: "Gemini 2.5 Pro" } },
              },
            },
          },
        },
      },
      { type: "directory", path: "/home/test/.blackbean", experimental: { global: true } },
    ],
    modelDiscovery: [{ id: "gemini-2.5-pro" }, { id: "gemini-2.5-flash" }, { id: "gemini-2.5-flash-lite" }],
    onModelDiscover: (input) => discoveries.push(input),
    onModelVerify: (input) => {
      verified.push(input)

      return "ok"
    },
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })

  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable({ timeout: APP_READY_TIMEOUT })

  // 1. Settings → Providers and models → Google detail page → Edit env connection.
  await page.keyboard.press("Control+,")
  const settings = page.getByTestId("settings-screen")
  await settings.getByRole("tab", { name: "Providers and models", exact: true }).click()
  await settings.getByRole("button", { name: /Google/ }).click()

  const group = settings.getByRole("radiogroup", { name: "Google", exact: true })

  const envRow = group.locator(".settings-provider-account-row").filter({
    has: page.getByRole("radio", { name: "Environment ($GEMINI_API_KEY)", exact: true }),
  })

  await expect(envRow).toBeVisible()
  await envRow.getByRole("button", { name: "Edit", exact: true }).click()

  const envInput = settings.getByLabel("Environment variable", { exact: true })
  await expect(envInput).toHaveValue("GEMINI_API_KEY")
  await expect(settings.getByLabel("Model ID", { exact: true })).toHaveValue("gemini-2.5-pro")
  await expect(settings.getByRole("textbox", { name: "Max context for model gemini-2.5-pro", exact: true })).toHaveValue("400000")
  await expect(settings.getByRole("group", { name: "Thinking strength for model gemini-2.5-pro", exact: true }).getByRole("checkbox", { name: "High", exact: true })).toBeChecked()

  await settings.locator("select").selectOption("generate")
  await settings.getByLabel("Model base URL", { exact: true }).fill("not a URL")
  await settings.getByRole("button", { name: "Save", exact: true }).click()
  await expect(settings.getByText("Enter an http or https URL.", { exact: true })).toBeVisible()
  await settings.getByLabel("Model base URL", { exact: true }).fill("  https://example.test/antigravity  ")
  await settings.getByLabel("Append /v1beta to a base URL without an API version", { exact: true }).check()

  await settings.getByRole("button", { name: "Fetch models", exact: true }).click()
  const fetched = page.getByRole("dialog", { name: "Fetched models", exact: true })
  await expect(fetched.getByRole("checkbox", { name: "gemini-2.5-flash", exact: true })).toBeVisible()
  await fetched.getByRole("checkbox", { name: "gemini-2.5-flash", exact: true }).click()
  await fetched.getByRole("button", { name: "Add selected", exact: true }).click()
  await expect(fetched).toBeHidden()
  expect(discoveries).toEqual([expect.objectContaining({ providerID: "google", env: "GEMINI_API_KEY" })])

  await envInput.fill("MY_GEMINI_KEY")

  const savedFromSettings = page.waitForRequest(
    (request) => request.method() === "PATCH" && new URL(request.url()).pathname === "/api/experimental/config",
  )

  await settings.getByRole("button", { name: "Save", exact: true }).click()
  expect((await savedFromSettings).postDataJSON()).toMatchObject({
    providers: {
      google: {
        env: ["MY_GEMINI_KEY"],
        models: { "gemini-2.5-pro": { package: "@opencode/ai/providers/google", settings: { baseURL: "https://example.test/antigravity", googleApiVersion: "v1beta" } } },
      },
    },
    experimental: {
      model_list: {
        google: {
          "gemini-2.5-pro": expect.objectContaining({ visible: true }),
          "gemini-2.5-flash": expect.objectContaining({ visible: true }),
        },
      },
    },
  })
  await expect(settings.getByRole("heading", { name: /^Google$/i })).toBeVisible()
  await expect(settings.getByRole("button", { name: "Add connection", exact: true })).toBeVisible()
  expect(keyConnects).toEqual([])

  // 2. Model picker → Manage added providers → Google → Edit env connection.
  await settings.getByRole("button", { name: "Close", exact: true }).click()
  await expect(settings).toBeHidden()
  await page.locator('[data-action="composer-model"]').click()
  const picker = page.getByRole("dialog", { name: "Select model", exact: true })
  await picker.getByRole("button", { name: "Manage added providers", exact: true }).click()
  const manage = page.getByRole("dialog", { name: "Manage added providers", exact: true })
  await manage.getByRole("button", { name: "Google", exact: true }).click()

  const manageGroup = manage.getByRole("radiogroup", { name: "Google", exact: true })
  await expect(manageGroup.getByRole("radio", { name: "Environment ($GEMINI_API_KEY)", exact: true })).toBeChecked()
  await manageGroup.getByRole("button", { name: "Edit", exact: true }).click()
  const editDialog = page.getByRole("dialog").last()
  const dialogEnvInput = editDialog.getByLabel("Environment variable", { exact: true })
  await expect(dialogEnvInput).toHaveValue("GEMINI_API_KEY")
  const proRow = editDialog.locator(".settings-custom-provider-model-row").filter({ has: page.getByRole("textbox", { name: "Max context for model gemini-2.5-pro", exact: true }) })
  await expect(proRow.locator("select")).toHaveValue("generate")
  await expect(proRow.getByLabel("Model base URL", { exact: true })).toHaveValue("https://example.test/antigravity")
  await expect(proRow.getByLabel("Append /v1beta to a base URL without an API version", { exact: true })).toBeChecked()

  await editDialog.getByRole("button", { name: "Fetch models", exact: true }).click()
  const dialogFetched = page.getByRole("dialog", { name: "Fetched models", exact: true })
  await expect(dialogFetched.getByRole("checkbox", { name: "gemini-2.5-flash-lite", exact: true })).toBeVisible()
  await dialogFetched.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(dialogFetched).toBeHidden()

  await dialogEnvInput.fill("GOOGLE_ALT_KEY")

  const savedFromManage = page.waitForRequest(
    (request) => request.method() === "PATCH" && new URL(request.url()).pathname === "/api/experimental/config",
  )

  await editDialog.getByRole("button", { name: "Save", exact: true }).click()
  expect((await savedFromManage).postDataJSON()).toMatchObject({
    providers: {
      google: {
        env: ["GOOGLE_ALT_KEY"],
      },
    },
  })
  await expect(manage).toBeVisible()
  expect(keyConnects).toEqual([])
  expect(verified).toEqual([])
})

test("google preset API key form toggles between official URL and custom request URL", async ({ page }) => {
  const discoveries: unknown[] = []
  const verified: unknown[] = []

  await mockWorkspace(page, {
    name: "GoogleEndpointToggle",
    provider: {
      all: [
        {
          id: "google",
          name: "Google",
          models: {
            "gemini-2.5-pro": { id: "gemini-2.5-pro", name: "Gemini 2.5 Pro" },
          },
        },
      ],
      connected: [],
    },
    integrations: [
      {
        id: "google",
        name: "Google",
        methods: [{ type: "key", label: "Gemini API key" }],
        connections: [],
      },
    ],
    configEntries: [{ type: "directory", path: "/home/test/.blackbean", experimental: { global: true } }],
    modelDiscovery: [{ id: "gemini-2.5-pro" }, { id: "gemini-2.5-flash" }],
    onModelDiscover: (input) => discoveries.push(input),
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
  await settings
    .locator(".settings-provider-row", { hasText: "Google" })
    .getByRole("button", { name: "Add", exact: true })
    .click()

  const endpointSelect = settings.getByRole("group", { name: "Request URL", exact: true }).getByRole("button")
  await expect(endpointSelect).toContainText("Use official URL")
  await expect(settings.getByRole("textbox", { name: "Request URL", exact: true })).toBeHidden()

  await endpointSelect.click()
  await page.getByRole("option", { name: "Custom request URL", exact: true }).click()

  const urlInput = settings.getByRole("textbox", { name: "Request URL", exact: true })
  await expect(urlInput).toBeVisible()
  await urlInput.fill("https://proxy.example/v1beta")
  await settings.getByLabel("API key", { exact: true }).fill("AIza-custom-test")

  await settings.getByRole("button", { name: "Fetch models", exact: true }).click()
  const fetched = page.getByRole("dialog", { name: "Fetched models", exact: true })
  await expect(fetched.getByRole("checkbox", { name: "gemini-2.5-pro", exact: true })).toBeVisible()
  await fetched.getByRole("checkbox", { name: "gemini-2.5-pro", exact: true }).click()
  await fetched.getByRole("button", { name: "Add selected", exact: true }).click()
  await expect(fetched).toBeHidden()

  expect(discoveries).toEqual([
    expect.objectContaining({
      providerID: "google",
      apiKey: "AIza-custom-test",
      baseURL: "https://proxy.example/v1beta",
      protocol: "google",
    }),
  ])

  const savedPatch = page.waitForRequest(
    (request) => request.method() === "PATCH" && new URL(request.url()).pathname === "/api/experimental/config",
  )

  await settings.getByRole("button", { name: "Add", exact: true }).click()
  expect((await savedPatch).postDataJSON()).toMatchObject({
    providers: {
      google: {
        settings: {
          baseURL: "https://proxy.example/v1beta",
        },
      },
    },
  })
  expect(verified).toEqual([])
})
