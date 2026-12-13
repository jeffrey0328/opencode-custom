import { expect, test } from "@playwright/test"
import { holdRoute, SERVER, T0 } from "../utils/app"
import { mockWorkspace } from "../utils/workspace"

test("archived conversations can be searched, restored and deleted without closing settings", async ({ page }) => {
  await mockWorkspace(page, {
    name: "Alpha",
    sessions: [
      {
        id: "ses_archive_restore",
        title: "Restore this conversation",
        time: { created: T0, updated: T0, archived: T0 },
      },
      {
        id: "ses_archive_delete",
        title: "Delete this conversation",
        directory: "C:/OpenCode/Beta",
        projectID: "proj_beta",
        time: { created: T0, updated: T0, archived: T0 + 1 },
      },
    ],
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await expect(page.getByRole("button", { name: "Home", exact: true })).toBeVisible()
  await page.keyboard.press("Control+,")
  const settings = page.getByTestId("settings-screen")
  await settings.getByRole("tab", { name: "Archived conversations", exact: true }).click()
  const search = settings.getByRole("searchbox", { name: "Search conversation titles or projects" })
  const restore = settings.locator(".settings-archives-row").filter({ hasText: "Restore this conversation" })
  const remove = settings.locator(".settings-archives-row").filter({ hasText: "Delete this conversation" })
  await expect(restore).toBeVisible()
  await expect(remove).toBeVisible()

  await search.fill("Restore this")
  await expect(restore).toBeVisible()
  await expect(remove).toHaveCount(0)
  await search.fill("Beta")
  await expect(remove).toBeVisible()
  await expect(restore).toHaveCount(0)
  await search.fill("no such conversation")
  await expect(settings.getByText("No matching conversations", { exact: true })).toBeVisible()
  await search.clear()

  await restore.getByRole("button", { name: "Restore", exact: true }).click()
  await expect(restore).toHaveCount(0)
  await expect(remove).toBeVisible()
  await remove.getByRole("button", { name: "Delete session", exact: true }).click()
  const confirmation = page.getByRole("dialog", { name: "Delete session" })
  await expect(confirmation).toContainText("Delete this conversation")
  await confirmation.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(confirmation).toBeHidden()
  await expect(remove).toBeVisible()
  await remove.getByRole("button", { name: "Delete session", exact: true }).click()
  await confirmation.getByRole("button", { name: "Delete session", exact: true }).click()
  await expect(confirmation).toBeHidden()
  await expect(settings.getByText("No archived conversations", { exact: true })).toBeVisible()
})

test("a stalled delete reports an uncertain result and later completion remains safe", async ({ page }) => {
  await mockWorkspace(page, {
    name: "Alpha",
    sessions: [
      { id: "ses_archive_stalled", title: "Slow deletion", time: { created: T0, updated: T0, archived: T0 } },
    ],
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  const pending = await holdRoute(page, /\/api\/session\/ses_archive_stalled(?:\?.*)?$/, { method: "DELETE" })
  await page.clock.install()
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await expect(page.getByRole("button", { name: "Home", exact: true })).toBeVisible()
  await page.keyboard.press("Control+,")
  const settings = page.getByTestId("settings-screen")
  await settings.getByRole("tab", { name: "Archived conversations", exact: true }).click()
  const row = settings.locator(".settings-archives-row").filter({ hasText: "Slow deletion" })
  await row.getByRole("button", { name: "Delete session", exact: true }).click()
  await page.getByRole("dialog", { name: "Delete session" }).getByRole("button", { name: "Delete session" }).click()
  await pending.arrived
  await page.clock.fastForward(30_000)
  await expect(
    page.getByText("Deletion is taking longer than expected. Check the conversation before trying again."),
  ).toBeVisible()
  pending.release()
  await expect(settings.getByText("No archived conversations", { exact: true })).toBeVisible()
})
