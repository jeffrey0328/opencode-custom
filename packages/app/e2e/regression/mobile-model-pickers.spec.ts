import { expect, test, type Page } from "@playwright/test"
import { fixture, installStressSessionTabs } from "../utils/session-fixture"
import { sessionHref } from "../utils/app"
import { openWithDirection } from "../utils/direction"
import { mockOpenCodeServer } from "../utils/mock-server"
import { expectAppVisible } from "../utils/waits"

for (const direction of ["ltr", "rtl"] as const) {
  for (const paid of [true, false]) {
    test(`mobile model and variant pickers use drawers with ${paid ? "paid" : "free"} models in ${direction}`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width: 390, height: 844 })
      await openPickerSession(page, direction, paid)
      const model = page.locator('[data-action="composer-model"]')
      const models = page.getByRole("dialog", { name: "Select model", exact: true })
      const search = models.getByRole("searchbox", { name: "Search models", exact: true })

      await expect(model).toHaveText("Mobile Model A")
      await model.click()
      await expect(models.locator('[data-slot="model-selector-drawer"]')).toBeFocused()
      await expect(search).not.toBeFocused()
      await expect(models).toBeInViewport({ ratio: 1 })
      await expect(models).not.toHaveAttribute("data-transitioning")
      await expect(models.locator('[data-slot="model-thinking-controls"]')).toHaveCount(0)
      await models.screenshot({ path: testInfo.outputPath("variants.png") })
      await page.locator('[data-slot="mobile-drawer-overlay"]').click({ position: { x: 10, y: 10 } })
      await expect(models).toBeHidden()
      await expect(model).toHaveText("Mobile Model A")
      await expect(model).toBeFocused()

      await model.click()
      await page.keyboard.press("Escape")
      await expect(models).toBeHidden()
      await expect(model).toBeFocused()

      await model.click()
      await models.getByRole("button", { name: /OpenCode/ }).click()
      await expect(models.getByRole("button", { name: /Mobile Model A/ })).toHaveAttribute("aria-pressed", "true")
      await expect(models).toBeInViewport({ ratio: 1 })
      await expect(models).not.toHaveAttribute("data-transitioning")
      await expect(models.getByRole("button", { name: "Close", exact: true })).toHaveCount(0)
      await expect(models).toBeInViewport({ ratio: 1 })
      await expect(models).not.toHaveAttribute("data-transitioning")
      await expect
        .poll(() =>
          models.evaluate((element) => {
            const drawer = element.getBoundingClientRect()
            const search = element.querySelector(".phone-model-search")!.getBoundingClientRect()
            const rows = element.querySelector(".phone-model-rows")!.getBoundingClientRect()
            const row = element.querySelector(".phone-model-rows button")!.getBoundingClientRect()

            return {
              searchLeft: Math.round(search.left - drawer.left),
              searchRight: Math.round(drawer.right - search.right),
              rowsLeft: Math.round(rows.left - drawer.left),
              rowsRight: Math.round(drawer.right - rows.right),
              rowLeft: Math.round(row.left - rows.left),
              rowRight: Math.round(rows.right - row.right),
            }
          }),
        )
        .toEqual({
          searchLeft: 8,
          searchRight: 8,
          rowsLeft: 6,
          rowsRight: 6,
          rowLeft: 0,
          rowRight: 0,
        })
      await expect(models.getByRole("button", { name: /Mobile Model A/ })).toHaveCSS("padding-inline-start", "12px")
      await expect(models.getByRole("button", { name: /Mobile Model A/ })).toHaveCSS("padding-block-start", "6px")
      await models.screenshot({ path: testInfo.outputPath("models.png") })
      await search.click()
      await expect(search).toBeFocused()
      await search.fill("no-matching-model")
      await expect(models.getByText("No model results", { exact: true })).toBeVisible()
      await search.fill("Mobile Model B")
      await expect(models.getByRole("button", { name: /Mobile Model A/ })).toHaveCount(0)
      await models.getByRole("button", { name: /Mobile Model B/ }).click()
      await expect(models).toBeHidden()
      await expect(model).toHaveText("Mobile Model B")
      await expect(page.getByRole("textbox", { name: "Prompt", exact: true })).toBeFocused()

      await model.click()
      await expect(search).toHaveValue("")
      await expect(models.locator('[data-slot="model-selector-drawer"]')).toBeFocused()
      await models.getByRole("button", { name: /OpenCode/ }).click()
      await expect(models.getByRole("button", { name: /Mobile Model B/ })).toHaveAttribute("aria-pressed", "true")
      await expect
        .poll(() => models.evaluate((element) => new DOMMatrixReadOnly(getComputedStyle(element).transform).m42))
        .toBe(0)
      await expect(models).not.toHaveAttribute("data-transitioning")
      await page.locator('[data-slot="mobile-drawer-overlay"]').click({ position: { x: 10, y: 10 } })
      await expect(models).toBeHidden()
      await expect(model).toBeFocused()

      if (paid) {
        await model.click()
        await models.getByRole("button", { name: "Manage models", exact: true }).click()
        await expect(models).toBeHidden()
        await expect(page.getByRole("dialog", { name: "Manage models", exact: true })).toBeVisible()
        await expect(page.getByRole("dialog")).toHaveCount(1)

        return
      }

      await model.click()
      await models.getByRole("button", { name: "Add provider", exact: true }).click()
      await expect(models).toBeHidden()
      const providers = page.getByRole("dialog", { name: "Add provider", exact: true })
      await expect(providers.getByRole("searchbox", { name: "Search providers", exact: true })).toBeFocused()
      await expect(page.getByRole("dialog")).toHaveCount(1)
    })
  }

  test(`desktop model button opens the model dialog in ${direction}`, async ({ page }) => {
    const { composer, model, variant, dialog } = await openDesktopPicker(page, direction)
    await variant.click()
    await page.getByRole("menuitemradio", { name: "High", exact: true }).click()
    await expect(variant).toHaveText("High")
    await expect(model).toHaveAttribute("data-control-type", "dialog")
    await model.click()
    await expect(dialog.getByRole("combobox", { name: "Search models", exact: true })).toBeFocused()
    await expect(page.getByRole("menu")).toHaveCount(0)
    await dialog.getByRole("option", { name: "OpenCode 3 models", exact: true }).click()
    await dialog.locator('[data-option-key="opencode:mobile-b"]').click()
    await expect(dialog).toBeHidden()
    await expect(model).toHaveText("Mobile Model B")
    await expect(variant).toHaveText("High")
    await expect(page.locator('[data-slot="mobile-drawer-content"]')).toHaveCount(0)
    await expect(composer.getByRole("textbox", { name: "Prompt", exact: true })).toBeFocused()
  })

  test(`model dialog selects a model without a thinking submenu in ${direction}`, async ({ page }) => {
    const { model, variant, dialog } = await openDesktopPicker(page, direction)
    await model.click()
    await dialog.getByRole("option", { name: "OpenCode 3 models", exact: true }).click()
    await dialog.locator('[data-option-key="opencode:mobile-a"]').hover()
    await expect(dialog.locator('[data-slot="model-dialog-flyout"]')).toHaveCount(0)
    await dialog.locator('[data-option-key="opencode:mobile-b"]').hover()
    await expect(dialog.locator('[data-option-key="opencode:mobile-b"]')).not.toContainText("Max")
    await dialog.locator('[data-option-key="opencode:mobile-b"]').click()
    await expect(dialog).toBeHidden()
    await expect(model).toHaveText("Mobile Model B")
    await variant.click()
    await page.getByRole("menuitemradio", { name: "Max", exact: true }).click()
    await expect(variant).toHaveText("Max")
  })

  test(`model dialog arrow keys select a model in ${direction}`, async ({ page }) => {
    const { composer, model, variant, dialog } = await openDesktopPicker(page, direction)
    const search = dialog.getByRole("combobox", { name: "Search models", exact: true })
    const next = direction === "rtl" ? "ArrowLeft" : "ArrowRight"
    await model.click()
    await expect(search).toBeFocused()
    await search.press(next)
    await expect(dialog.getByRole("button", { name: "Back to providers", exact: true })).toBeVisible()
    await search.press(next)
    await expect(dialog.locator('[data-slot="model-dialog-flyout"]')).toHaveCount(0)
    await search.press("Escape")
    await expect(dialog.getByRole("listbox", { name: "Model providers", exact: true })).toBeVisible()
    await search.press("Escape")
    await expect(dialog).toBeHidden()
    await expect(variant).toHaveText("balanced")

    await model.click()
    await search.fill("Mobile Model A")
    await search.press("ArrowDown")
    await search.press(next)
    await expect(dialog.locator('[data-slot="model-dialog-flyout"]')).toHaveCount(0)
    await search.press("Enter")
    await expect(dialog).toBeHidden()
    await expect(model).toHaveText("Mobile Model A")
    await expect(variant).toHaveText("balanced")
    await expect(composer.getByRole("textbox", { name: "Prompt", exact: true })).toBeFocused()
  })

  test(`model shortcut opens the model dialog in ${direction}`, async ({ page }) => {
    const { composer, model, variant, dialog } = await openDesktopPicker(page, direction)
    const prompt = composer.getByRole("textbox", { name: "Prompt", exact: true })
    await prompt.fill("keep me")
    await prompt.press("ControlOrMeta+Quote")
    const search = dialog.getByRole("combobox", { name: "Search models", exact: true })
    await expect(search).toBeFocused()
    await search.press("Enter")
    await expect(dialog.getByRole("button", { name: "Back to providers", exact: true })).toBeVisible()
    await search.press("Enter")
    await expect(dialog).toBeHidden()
    await expect(model).toHaveText("Mobile Model A")
    await expect(variant).toHaveText("balanced")
    await expect(prompt).toBeFocused()
    await expect(prompt).toHaveText("keep me")
  })
}

test("desktop model button shows only the choose-model hint, not the model details", async ({ page }) => {
  const { model } = await openDesktopPicker(page, "ltr")
  await model.hover()
  const tooltip = page.getByRole("tooltip")
  await expect(tooltip).toContainText("Choose model")
  await expect(tooltip.getByText("1,000,000", { exact: true })).toHaveCount(0)
  await expect(tooltip.getByText("Input & Output", { exact: true })).toHaveCount(0)
})

test("model dialog browsing needs two steps and search selects in one", async ({ page }) => {
  const { model, dialog } = await openDesktopPicker(page, "ltr")
  const search = dialog.getByRole("combobox", { name: "Search models", exact: true })
  const provider = dialog.getByRole("option", { name: "OpenCode 3 models", exact: true })
  const modelB = dialog.getByRole("option", { name: /^Mobile Model B/ })
  await model.click()
  await expect(provider).toHaveAttribute("aria-current", "true")
  await expect(modelB).toHaveCount(0)
  await search.press("Enter")
  await expect(modelB).toBeVisible()
  await expect(model).toHaveText("Mobile Model A")

  await search.fill("mobile-c")
  await expect(dialog.getByRole("option", { name: /^Mobile Model C OpenCode/ })).toBeVisible()
  await search.clear()
  await expect(modelB).toBeVisible()
  await modelB.click()
  await expect(dialog).toBeHidden()
  await expect(model).toHaveText("Mobile Model B")
  await model.click()
  await expect(provider).toBeVisible()
  await search.fill("mobile-c")
  await expect(dialog.getByRole("option")).toHaveCount(1)
  await search.press("Enter")
  await expect(dialog).toBeHidden()
  await expect(model).toHaveText("Mobile Model C")
})

test("model dialog Escape returns to providers before closing", async ({ page }) => {
  const { model, dialog } = await openDesktopPicker(page, "ltr")
  const search = dialog.getByRole("combobox", { name: "Search models", exact: true })
  const providers = dialog.getByRole("listbox", { name: "Model providers", exact: true })
  const back = dialog.getByRole("button", { name: "Back to providers", exact: true })
  await model.click()
  await expect(search).toBeFocused()
  await search.press("Enter")
  await expect(back).toBeVisible()
  await search.press("Backspace")
  await expect(providers).toBeVisible()
  await search.press("Enter")
  await search.press("Alt+ArrowUp")
  await expect(providers).toBeVisible()
  await search.press("Enter")
  await back.click()
  await expect(providers).toBeVisible()
  await expect(search).toBeFocused()
  await search.press("Enter")
  await search.press("Escape")
  await expect(providers.getByRole("option", { name: "OpenCode 3 models", exact: true })).toHaveAttribute(
    "aria-current",
    "true",
  )
  await search.press("Escape")
  await expect(dialog).toBeHidden()
  await expect(model).toHaveText("Mobile Model A")
})

test("model dialog opens Manage models from its search row with Enter", async ({ page }) => {
  const { model, dialog } = await openDesktopPicker(page, "ltr")
  await model.click()
  const search = dialog.getByRole("combobox", { name: "Search models", exact: true })
  const manage = dialog.getByRole("button", { name: "Manage models", exact: true })
  await expect(search).toBeFocused()
  await search.press("Tab")
  await expect(manage).toBeFocused()
  await manage.press("Enter")
  await expect(page.getByRole("dialog", { name: "Manage models", exact: true })).toBeVisible()
  await expect(model).toHaveText("Mobile Model A")
})

test.describe("touch composer pickers", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test("model and thinking level choose with one tap", async ({ page }) => {
    await openPickerSession(page, "ltr", true)
    expect(await page.evaluate(() => matchMedia("(hover: none)").matches)).toBe(true)
    const model = page.locator('[data-action="composer-model"]')
    const models = page.getByRole("dialog", { name: "Select model", exact: true })
    const variant = page.getByRole("button", { name: "Choose model variant", exact: true })

    await expect(model).toHaveText("Mobile Model A")
    await model.tap()
    await expect(models.locator('[data-slot="model-thinking-controls"]')).toHaveCount(0)
    await page.locator('[data-slot="mobile-drawer-overlay"]').tap({ position: { x: 10, y: 10 } })
    await expect(models).toBeHidden()
    await expect(model).toHaveText("Mobile Model A")
    await expect(model).toHaveCSS("pointer-events", "auto")
    await expect(model).toHaveCSS("opacity", "1")
    await variant.tap()
    const levels = page.getByRole("dialog", { name: "Choose model variant", exact: true })
    await levels.getByRole("button", { name: "Max", exact: true }).tap()
    await expect(variant).toHaveText("Max")
    await expect(model).toHaveText("Mobile Model A")

    await model.tap()
    await expect(models.locator('[data-slot="model-selector-drawer"]')).toBeFocused()
    const search = models.getByRole("searchbox", { name: "Search models", exact: true })
    await expect(search).not.toBeFocused()
    await search.tap()
    await expect(search).toBeFocused()
  })
})

async function openDesktopPicker(page: Page, direction: "ltr" | "rtl") {
  await page.setViewportSize({ width: 1280, height: 900 })
  await openPickerSession(page, direction, true)
  const composer = page.locator('[data-component="composer"]')

  return {
    composer,
    model: composer.locator('[data-action="composer-model"]'),
    variant: composer.getByRole("button", { name: "Choose model variant", exact: true }),
    dialog: page.getByRole("dialog", { name: "Select model", exact: true }),
  }
}

async function openPickerSession(page: Page, direction: "ltr" | "rtl", paid: boolean) {
  const variants = {
    a: { balanced: {}, high: {}, max: {} },
    b: { none: {}, balanced: {}, high: {}, max: {} },
    c: {},
  }

  await mockOpenCodeServer(page, {
    ...fixture,
    sessions: fixture.sessions.map((session) => ({
      ...session,
      model: { id: "mobile-a", providerID: "opencode", variant: "balanced" },
    })),
    provider: {
      all: [
        {
          id: "opencode",
          name: "OpenCode",
          models: Object.fromEntries(
            (["a", "b", "c"] as const).map((id) => [
              `mobile-${id}`,
              {
                id: `mobile-${id}`,
                name: `Mobile Model ${id.toUpperCase()}`,
                cost: { input: paid ? 1 : 0, output: paid ? 1 : 0 },
                limit: { context: id === "c" ? 262_144 : 1_000_000 },
                capabilities: {
                  tools: id !== "c",
                  input: id === "c" ? ["text"] : ["text", "image", "pdf"],
                  output: ["text"],
                },
                variants: variants[id],
              },
            ]),
          ),
        },
      ],
      connected: ["opencode"],
      default: { providerID: "opencode", modelID: "mobile-a" },
    },
    pageMessages: () => ({ items: [] }),
  })
  await installStressSessionTabs(page)
  await page.addInitScript((direction) => {
    localStorage.setItem("opencode-color-scheme", direction === "rtl" ? "dark" : "light")
    localStorage.setItem(
      "opencode.global.dat:model",
      JSON.stringify({
        user: ["a", "b", "c"].map((id) => ({ providerID: "opencode", modelID: `mobile-${id}`, visibility: "show" })),
        recent: [],
        variant: {},
      }),
    )
  }, direction)
  await openWithDirection(page, sessionHref(fixture.targetID), direction)
  await expectAppVisible(page.getByRole("textbox", { name: "Prompt", exact: true }))
  await expect(page.getByRole("textbox", { name: "Prompt", exact: true })).toBeEditable()
}
