import { expect, test, type Page } from "@playwright/test"
import { fixture, installStressSessionTabs, mockStressTimeline } from "../utils/session-fixture"
import { sessionHref, draftHref } from "../utils/app"
import { openWithDirection } from "../utils/direction"

for (const direction of ["ltr", "rtl"] as const) {
  for (const screen of [
    { name: "home", href: () => "/", panel: (page: Page) => page.locator('[data-slot="home-panel"]') },
    {
      name: "new-session",
      href: () => draftHref("shell-spacing-draft"),
      panel: (page: Page) => page.locator('[data-component="new-session"]'),
    },
    {
      name: "session",
      href: () => sessionHref(fixture.targetID),
      panel: (page: Page) => page.locator('[data-slot="session-chat-panel"]'),
    },
    { name: "settings", href: () => "/settings", panel: (page: Page) => page.getByTestId("settings-screen") },
  ]) {
    test(`${screen.name} keeps the desktop gutter from the responsive breakpoint in ${direction}`, async ({ page }) => {
      await page.setViewportSize({ width: 768, height: 900 })
      await mockStressTimeline(page)

      if (screen.name === "new-session") await installStressSessionTabs(page, { draftID: "shell-spacing-draft" })
      await openWithDirection(page, screen.href(), direction)
      await expect(page.locator("html")).toHaveAttribute("dir", direction)

      const panel = screen.panel(page)

      await expect(panel).toBeVisible()
      await expect(panel).toHaveCSS("--shell-inline-inset", "8px")
      await expect(panel).toHaveCSS("--shell-top-inset", "8px")
      await expect
        .poll(async () => {
          const bounds = await panel.boundingBox()
          const main = await page.getByRole("main").boundingBox()

          return bounds && main && { x: bounds.x - main.x, width: main.width - bounds.width }
        })
        .toEqual({ x: 8, width: 16 })
    })
  }

  test(`the phone shell fills the screen below the responsive breakpoint in ${direction}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await mockStressTimeline(page)
    await openWithDirection(page, "/", direction)
    await expect(page.locator("html")).toHaveAttribute("dir", direction)

    const list = page.locator('[data-slot="home-mobile-list"]')
    await expect(list).toBeVisible()
    // The list starts under the 60px phone header and its search field, and fills the rest of the screen.
    await expect.poll(async () => list.boundingBox()).toEqual({ x: 0, y: 120, width: 390, height: 724 })
  })
}
