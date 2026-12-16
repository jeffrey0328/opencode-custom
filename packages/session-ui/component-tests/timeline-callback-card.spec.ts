import { expect, test } from "../../lab/playwright/test"

// A background callback reads as one compact text line instead of a full-width bordered card: kind, a separator, and
// the title, at the tool line's 13px/16px metrics, so it sits inline with the text around it.
test("renders a callback as a compact inline text line", async ({ mount }) => {
  const timeline = await mount("current-session-research-agents--delegate-focused-tasks")

  const card = timeline.locator('[data-component="callback-card"]')
  const entry = card.locator('[data-component="callback-entry"]')

  await expect(card).toHaveCount(1)
  await expect(entry).toHaveCount(1)
  await expect(card).toHaveCSS("border-width", "0px")
  await expect(entry.locator('[data-slot="callback-entry-kind"]')).toHaveText("Subagent callback")
  await expect(entry.locator('[data-slot="callback-entry-title"]')).toHaveText("Review current Session fixtures")
  await expect(entry.locator('[data-slot="callback-entry-kind"]')).toHaveCSS("font-size", "13px")
  await expect(entry.locator('[data-slot="callback-entry-kind"]')).toHaveCSS("line-height", "16px")
})

// Consecutive callbacks stack as separate compact lines in one card, each opening its own dialog.
test("stacks several callbacks as separate lines and opens each report", async ({ mount }) => {
  const timeline = await mount("current-session-timeline-rows--conversation", { args: { scenario: "notices" } })

  const entries = timeline.locator('[data-component="callback-card"] [data-component="callback-entry"]')

  await expect(entries).toHaveCount(2)
  await expect(entries.nth(0)).toContainText("Subagent callback")
  await expect(entries.nth(1)).toContainText("Session callback")

  await entries.nth(0).click()

  const dialog = timeline.page().getByRole("dialog")
  await expect(dialog.getByRole("heading", { name: "Subagent callback" })).toBeVisible()
  await expect(dialog).toContainText("Search code")
})
