import { expect, test } from "@playwright/test"
import { SERVER } from "../utils/app"
import { APP_READY_TIMEOUT } from "../utils/waits"
import { mockWorkspace } from "../utils/workspace"

test("provider home keeps model management within each provider", async ({ page }) => {
  await mockWorkspace(page, {
    name: "ProviderHomeModels",
    provider: {
      all: [{ id: "alpha", name: "Alpha", models: { example: { id: "example", name: "Example" } } }],
      connected: ["alpha"],
      default: { providerID: "alpha", modelID: "example" },
    },
    configEntries: [
      {
        type: "document",
        path: "/home/test/.blackbean/opencode.jsonc",
        info: { experimental: { model_list: { alpha: { example: { visible: true } } } } },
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
  await expect(settings.getByText("Model parameter library", { exact: true })).toHaveCount(0)
  await expect(settings.getByRole("button", { name: "Add model", exact: true })).toHaveCount(0)
  await settings.getByRole("button", { name: /Alpha/ }).click()
  await settings.getByRole("button", { name: "Manage models", exact: true }).click()
  await expect(
    page.getByRole("dialog", { name: "Alpha", exact: true }).getByRole("switch", { name: "Example" }),
  ).toBeChecked()
})
