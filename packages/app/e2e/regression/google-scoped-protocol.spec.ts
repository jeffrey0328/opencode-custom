import { expect, test } from "@playwright/test"
import { SERVER } from "../utils/app"
import { APP_READY_TIMEOUT } from "../utils/waits"
import { mockWorkspace } from "../utils/workspace"

test("Google key account saves model protocol without losing sibling models", async ({ page }) => {
  const verified: unknown[] = []
  await mockWorkspace(page, {
    name: "GoogleScopedProtocol",
    provider: {
      all: [
        {
          id: "google",
          name: "Google",
          models: { pro: { id: "pro", name: "Pro" }, flash: { id: "flash", name: "Flash" } },
        },
      ],
      connected: ["google"],
      default: { providerID: "google", modelID: "pro" },
    },
    integrations: [
      {
        id: "google",
        name: "Google",
        methods: [{ type: "key", label: "API key" }],
        connections: [{ type: "credential", id: "cred_google", label: "Work", method: "key" }],
      },
    ],
    configEntries: [
      {
        type: "document",
        path: "/home/test/.blackbean/opencode.jsonc",
        info: {
          providers: { google: { package: "@ai-sdk/google", settings: { baseURL: "https://google.test/v1beta" } } },
          experimental: {
            connection_models: {
              cred_google: {
                google: {
                  base_url: "https://google.test/v1beta",
                  list: { pro: { visible: true }, flash: { visible: true } },
                  models: { pro: { name: "Pro" }, flash: { name: "Flash", limit: { context: 64000 } } },
                },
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
  await settings.getByRole("button", { name: /google/i }).click()
  await settings
    .getByRole("radiogroup", { name: /google/i })
    .getByRole("button", { name: "Edit", exact: true })
    .click()

  const pro = settings
    .locator(".settings-custom-provider-model-row")
    .filter({ has: page.getByLabel("Max context for model pro", { exact: true }) })

  await pro.locator("select").selectOption("generate")
  await pro.getByLabel("Append /v1beta to a base URL without an API version", { exact: true }).check()

  const saved = page.waitForRequest(
    (request) => request.method() === "PATCH" && new URL(request.url()).pathname === "/api/experimental/config",
  )

  await settings.getByRole("button", { name: "Save", exact: true }).click()
  expect((await saved).postDataJSON()).toMatchObject({
    providers: {
      google: {
        package: "@ai-sdk/google",
        models: {
          pro: { package: "@opencode/ai/providers/google", settings: { googleApiVersion: "v1beta" } },
          flash: { name: "Flash", limit: { context: 64000 } },
        },
      },
    },
    experimental: { model_credential: "cred_google", model_base_url: "https://google.test/v1beta" },
  })
  expect(verified).toEqual([])
})
