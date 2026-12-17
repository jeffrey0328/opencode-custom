import { expect, test } from "../../lab/playwright/test"

test("a provider's long model list starts at the top when reopened", async ({ mount, page }) => {
  await mount("app-dialog-model-selector--long-list")
  const picker = page.getByRole("dialog")
  const search = picker.getByRole("combobox", { name: "Search models", exact: true })
  const zeta = picker.getByRole("option", { name: "Zeta 24 models", exact: true })

  await zeta.click()
  const first = picker.getByRole("option", { name: /^Zeta Model 1(?: |$)/ })
  const last = picker.getByRole("option", { name: /^Zeta Model 9(?: |$)/ })
  await expect(first).toBeInViewport()
  await expect(last).not.toBeInViewport()
  await search.press("End")
  await expect(last).toBeInViewport()
  await expect(last).toHaveAttribute("aria-selected", "true")

  await picker.getByRole("button", { name: "Back to providers", exact: true }).click()
  await zeta.click()
  await expect(first).toBeInViewport()
  await expect(first).toHaveAttribute("aria-selected", "true")
  await expect(last).not.toBeInViewport()
})

test("saved favorites and recent models stay in their providers", async ({ mount, page }) => {
  await mount("app-dialog-model-selector--favorites")
  const picker = page.getByRole("dialog")
  const sonnet = picker.getByRole("option", { name: /^Claude Sonnet 5/ })
  const opus = picker.getByRole("option", { name: /^Claude Opus 5\.5/ })

  await expect(picker.getByRole("listbox", { name: "Model providers", exact: true })).toBeVisible()
  await expect(sonnet).toHaveCount(0)
  await expect(opus).toHaveCount(0)
  await picker.getByRole("option", { name: /^Anthropic .*1 model$/ }).click()
  await expect(sonnet).toHaveCount(1)
  await expect(opus).toHaveCount(0)
  await expect(picker.getByRole("menuitem", { name: /Favorite/i })).toHaveCount(0)
})

test("model selection has no strength label or submenu and works by pointer and keyboard", async ({ mount, page }) => {
  const component = await mount("app-dialog-model-selector--dialog")
  const picker = page.getByRole("dialog")
  const search = picker.getByRole("combobox", { name: "Search models", exact: true })
  await search.fill("Claude Opus")
  const opus = picker.getByRole("option", { name: /^Claude Opus 5\.5/ })
  await opus.hover()
  await expect(opus).not.toContainText(/medium|high|thinking/i)
  await expect(picker.locator('[data-slot="model-dialog-flyout"]')).toHaveCount(0)
  await search.press("ArrowDown")
  await search.press("ArrowRight")
  await expect(picker.getByRole("menuitemradio")).toHaveCount(0)
  await search.press("Enter")
  await expect(picker).toBeHidden()
  await expect(component.getByRole("button", { name: "Claude Opus 5.5", exact: true })).toBeVisible()

  await component.getByRole("button", { name: "Claude Opus 5.5", exact: true }).click()
  await search.fill("Claude Sonnet")
  await picker.getByRole("option", { name: /^Claude Sonnet 5/ }).click()
  await expect(picker).toBeHidden()
  await expect(component.getByRole("button", { name: "Claude Sonnet 5", exact: true })).toBeVisible()
})

test("the title model setting can still select an explicit thinking level", async ({ mount, page }) => {
  const component = await mount("app-dialog-model-selector--title-model")
  const picker = page.getByRole("dialog")
  const search = picker.getByRole("combobox", { name: "Search models" })
  const level = picker.getByRole("button", { name: "Claude Opus 5.5 Thinking strength" })
  await search.fill("Claude Opus")
  await search.press("Tab")
  await expect(level).toBeFocused()
  await level.press("Enter")
  await page.getByRole("menuitem", { name: "High", exact: true }).click()
  await expect(picker).toBeHidden()
  await expect(component.getByRole("button", { name: "Claude Opus 5.5", exact: true })).toBeVisible()
  await expect(component.getByRole("status")).toHaveText("high")
})

test("provider management matches the picker rows and returns by keyboard", async ({ mount, page }) => {
  await mount("app-dialog-model-selector--workspace")
  const picker = page.getByRole("dialog", { name: "Select model", exact: true })
  const row = picker.getByRole("option", { name: /OpenCode Personal/ })
  const height = await row.evaluate((element) => element.getBoundingClientRect().height)
  await picker.getByRole("button", { name: "Manage added providers", exact: true }).click()
  const manage = page.getByRole("dialog", { name: "Manage added providers", exact: true })
  const provider = manage.getByRole("button", { name: "OpenCode Console", exact: true })
  await expect(provider).toHaveCSS("height", `${height}px`)
  await provider.focus()
  await expect(provider).toHaveCSS("outline-offset", "-2px")
  await page.keyboard.press("Enter")
  const back = manage.getByRole("button", { name: "Back to providers", exact: true })
  await expect(back).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(provider).toBeFocused()
  await page.setViewportSize({ width: 390, height: 600 })
  await expect(manage).toBeInViewport()
  await expect(provider).toBeInViewport()
  await page.keyboard.press("Escape")
  await expect(manage).toBeHidden()
  await expect(picker).toBeVisible()
})

test("the subscription footer follows the picker content column", async ({ mount, page }) => {
  await mount("app-dialog-model-selector--chatgpt-plan")
  const picker = page.getByRole("dialog", { name: "Select model", exact: true })
  const plan = picker.locator('[data-slot="model-dialog-plan"]')
  const keys = picker.locator('[data-slot="model-dialog-keys"]')
  const manage = picker.getByRole("button", { name: "Manage added providers", exact: true })
  await expect(plan.getByRole("link")).toBeVisible()

  const positions = await Promise.all(
    [plan, keys, manage].map((locator) =>
      locator.evaluate((element) => {
        const rect = element.getBoundingClientRect()
        const style = getComputedStyle(element)

        return rect.left + parseFloat(style.paddingInlineStart)
      }),
    ),
  )

  expect(positions[0]).toBe(positions[1])
  expect(positions[1]).toBe(positions[2])
})
