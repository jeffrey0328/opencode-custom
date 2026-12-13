import { expect, test } from "@playwright/test"
import { SERVER } from "../utils/app"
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
  await expect(settings.getByLabel("Provider ID", { exact: true })).toHaveCount(0)
  await settings.getByRole("button", { name: "Add", exact: true }).click()
  await expect(settings.getByText("Enter an API URL.", { exact: true })).toBeVisible()
  await expect(settings.getByText("Enter at least one model ID.", { exact: true })).toBeVisible()
  await expect(settings.getByLabel("Provider ID", { exact: true })).toBeVisible()
  await settings.getByLabel("Display name", { exact: true }).fill("Acme")
  await settings.getByLabel("Request URL", { exact: true }).fill("https://acme.test/v1")
  await settings.getByLabel("Model IDs", { exact: true }).fill("acme-large, acme-small")
  expect(errors).toEqual([])

  const saved = page.waitForRequest(
    (request) => request.method() === "PATCH" && new URL(request.url()).pathname === "/api/experimental/config",
  )

  await settings.getByRole("button", { name: "Add", exact: true }).click()
  expect((await saved).postDataJSON()).toMatchObject({
    providers: { acme: { name: "Acme", models: { "acme-large": {}, "acme-small": {} } } },
  })
  await expect(settings.getByRole("button", { name: "Add provider", exact: true })).toBeVisible()
  expect(errors).toEqual([])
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
        connections: connected.value ? [{ type: "credential", id: "cred_example", label: "API key", method: "key" }] : [],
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
  expect(attempts).toEqual([{ integrationID: "openrouter", body: expect.objectContaining({ key: "example-test-key" }) }])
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
