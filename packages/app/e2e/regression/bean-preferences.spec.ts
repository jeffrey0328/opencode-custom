import { expect, test } from "@playwright/test"
import { SERVER } from "../utils/app"
import { mockWorkspace } from "../utils/workspace"

test("desktop preferences open from the shortcut and keep the workspace default", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" })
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

  // The closed list replays its exit as an inert layer that carries the list's markers; the live list is
  // the one without the exit marker.
  const menu = page.locator('[data-slot="select-v2-content"]:not([data-flyout-exit])')

  const entry = await menu.evaluate(async (element) => {
    const name = getComputedStyle(element).animationName
    await Promise.all(element.getAnimations().map((animation) => animation.finished.catch(() => undefined)))

    return name
  })

  expect(entry).not.toBe("none")

  const closing = await menu.evaluateHandle((element) => {
    const started: string[] = []
    element.addEventListener("animationstart", (event) => {
      if (event instanceof AnimationEvent && event.target === element) started.push(event.animationName)
    })

    return started
  })

  await page.getByRole("option", { selected: true }).click()
  // The list unmounts at once and replays its exit as an inert layer; the closing content itself animates
  // nothing, so the exit slide plays on the layer and not on the list that is already gone.
  await expect(menu).toHaveCount(0)
  await expect(page.locator("[data-flyout-exit]")).toHaveCount(1)
  expect(await closing.jsonValue()).toEqual([])
  await expect(settings.locator('[data-action="settings-shell"]')).toBeVisible()

  const trigger = settings.locator('[data-action="settings-timeline-width"] [data-component="select-v2"]')
  await expect(trigger).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(page.getByRole("option")).toHaveCount(2)
  await page.keyboard.press("Escape")
  await expect(menu).toHaveCount(0)
  await expect(settings.locator('[data-action="settings-shell"]')).toBeVisible()
  await expect(trigger).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(settings).toBeHidden()
  await page.keyboard.press("Control+,")
  await expect(settings.locator('[data-action="settings-shell"]')).toBeVisible()
  await expect(settings.locator('[data-action="settings-smooth-scrolling"]').getByRole("switch")).not.toBeChecked()
})
