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
