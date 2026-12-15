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

test("saved favorites and recent models stay in their providers and the flyout offers available levels", async ({
  mount,
  page,
}) => {
  await mount("app-dialog-model-selector--favorites")
  const picker = page.getByRole("dialog")
  const sonnet = picker.getByRole("option", { name: /^Claude Sonnet 5/ })
  const opus = picker.getByRole("option", { name: /^Claude Opus 5\.5/ })

  await expect(picker.getByRole("listbox", { name: "Model providers", exact: true })).toBeVisible()
  await expect(sonnet).toHaveCount(0)
  await expect(opus).toHaveCount(0)
  await picker.getByRole("option", { name: "Anthropic 1 model", exact: true }).click()
  await expect(sonnet).toHaveCount(1)
  await expect(opus).toHaveCount(0)
  await sonnet.hover()
  await expect(picker.getByRole("menuitemradio")).toHaveText(["thinking"])
  await expect(picker.getByRole("menuitem", { name: /Favorite/i })).toHaveCount(0)
})

test("global search finds models across providers and omits the flyout for a model without levels", async ({
  mount,
  page,
}) => {
  await mount("app-dialog-model-selector--dialog")
  const picker = page.getByRole("dialog")
  const search = picker.getByRole("combobox", { name: "Search models", exact: true })
  await search.fill("claude")
  await expect(picker.getByRole("option", { name: /^Claude Sonnet 5/ })).toBeVisible()
  await expect(picker.getByRole("option", { name: /^Claude Opus 5\.5/ })).toBeVisible()
  await search.fill("Big Pickle")
  const model = picker.getByRole("option", { name: /^Big Pickle/ })
  await model.hover()
  await expect(model.locator('[data-slot="model-dialog-variant"]')).toHaveCount(0)
  await search.press("ArrowDown")
  await search.press("ArrowRight")
  await expect(picker.getByRole("menuitemradio")).toHaveCount(0)
  await expect(picker.getByRole("menuitemcheckbox")).toHaveCount(0)
})

test("the draft's 168px thinking-strength panel and its close button", async ({ mount, page }) => {
  await mount("app-dialog-model-selector--dialog")
  const picker = page.getByRole("dialog")
  const search = picker.getByRole("combobox", { name: "Search models", exact: true })
  await search.fill("Claude Opus")
  await picker.getByRole("option", { name: /^Claude Opus 5\.5/ }).hover()

  const flyout = picker.locator('[data-slot="model-dialog-flyout"]')
  const high = flyout.getByRole("menuitemradio", { name: "High", exact: true })
  await expect(high).toBeVisible()
  await expect(flyout).toHaveCSS("width", "168px")
  await expect(high).toHaveCSS("height", "36px")

  // Shift+Tab walks back from the search field to the close control, and Enter there closes the dialog.
  await search.press("Shift+Tab")
  const close = picker.getByRole("button", { name: "Close", exact: true })
  await expect(close).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(picker).toBeHidden()
})

test("a level keeps its contrast on the panel's dark-scheme surface", async ({ mount, page }) => {
  await mount("app-dialog-model-selector--dialog", { globals: { theme: "dark" } })
  const picker = page.getByRole("dialog")
  await picker.getByRole("combobox", { name: "Search models", exact: true }).fill("Claude Opus")
  await picker.getByRole("option", { name: /^Claude Opus 5\.5/ }).hover()

  const flyout = picker.locator('[data-slot="model-dialog-flyout"]')
  const high = flyout.getByRole("menuitemradio", { name: "High", exact: true })
  await expect(high).toBeVisible()

  // The panel draws its own surface, so its levels cannot rely on the dialog's light prototype colours.
  const text = await high.evaluate((element) => getComputedStyle(element).color)
  const surface = await flyout.evaluate((element) => getComputedStyle(element).backgroundColor)
  expect(contrast(text, surface)).toBeGreaterThan(4.5)
})

const relative = (value: number) => {
  const channel = value / 255

  return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
}

const luminance = (color: string) => {
  const [red, green, blue] = (color.match(/\d+(?:\.\d+)?/g) ?? []).map(Number)

  return 0.2126 * relative(red) + 0.7152 * relative(green) + 0.0722 * relative(blue)
}

const contrast = (foreground: string, background: string) => {
  const [lighter, darker] = [luminance(foreground), luminance(background)].sort((left, right) => right - left)

  return (lighter + 0.05) / (darker + 0.05)
}
