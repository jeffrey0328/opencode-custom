import { expect, test } from "@playwright/test"
import { SERVER } from "../utils/app"
import { mockWorkspace } from "../utils/workspace"

test("desktop preferences open from the shortcut and keep the workspace default", async ({ page }) => {
  await mockWorkspace(page, {
    name: "Preferences",
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable()
  await page.keyboard.press("Control+,")

  const settings = page.getByTestId("settings-screen")
  await expect(settings.locator('[data-action="settings-shell"]')).toBeVisible()
  const workspace = settings.locator('[data-action="settings-workspace-right-open"]').getByRole("switch")
  await expect(workspace).not.toBeChecked()
  await settings.locator('[data-action="settings-workspace-right-open"] [data-slot="switch-control"]').click()
  await expect(workspace).toBeChecked()
  await expect(settings.locator('[data-action="settings-shared-side-panel"]')).toHaveCount(0)
  const smooth = settings.locator('[data-action="settings-smooth-scrolling"]')
  await expect(smooth).toBeVisible()
  await expect(smooth.getByRole("switch")).toBeChecked()
  await smooth.locator('[data-slot="switch-control"]').click()
  await expect(smooth.getByRole("switch")).not.toBeChecked()
  await settings.locator('[data-action="settings-timeline-width"]').click()
  await expect(page.getByRole("option")).toHaveCount(2)
  await expect(page.getByRole("option", { name: "Focused", exact: true })).toHaveCount(0)
  await page.keyboard.press("Escape")
  await page.keyboard.press("Escape")
  await expect(settings).toBeHidden()
  await page.keyboard.press("Control+,")
  await expect(settings.locator('[data-action="settings-shell"]')).toBeVisible()
  await expect(settings.locator('[data-action="settings-smooth-scrolling"]').getByRole("switch")).not.toBeChecked()
})
