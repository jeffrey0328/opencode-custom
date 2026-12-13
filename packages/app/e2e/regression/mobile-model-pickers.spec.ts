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
      const composer = page.locator('[data-component="composer"]')
      const variant = composer.getByRole("button", { name: "Choose model variant", exact: true })
      await expect(variant).toHaveText("balanced")
      await variant.click()
      const variants = page.getByRole("dialog", { name: "Choose model variant", exact: true })
      await expect(variants.getByRole("button", { name: "balanced", exact: true })).toHaveAttribute(
        "aria-pressed",
        "true",
      )
      await expect(variants.getByRole("button", { name: "Close", exact: true })).toHaveCount(0)
      await expect(variants).toBeInViewport({ ratio: 1 })
      await expect(variants).not.toHaveAttribute("data-transitioning")
      await variants.screenshot({ path: testInfo.outputPath("variants.png") })
      await page.keyboard.press("Escape")
      await expect(variants).toBeHidden()
      await expect(variant).toBeFocused()
      await variant.click()
      await variants.getByRole("button", { name: "high", exact: true }).click()
      await expect(variants).toBeHidden()
      await expect(variant).toHaveText("high")
      await expect(variant).toBeFocused()

      const model = composer.locator('[data-action="composer-model"]')
      await expect(model).toHaveText(paid ? "Mobile Model A" : "Mobile Model AFree")
      await expect(model).toHaveAttribute("data-control-type", "drawer")
      await model.click()
      const models = page.getByRole("dialog", { name: "Select model", exact: true })
      const search = models.getByRole("searchbox", { name: "Search models", exact: true })
      await expect(models.locator('[data-slot="model-selector-drawer"]')).toBeFocused()
      await expect(search).not.toBeFocused()
      await expect(models.getByRole("button", { name: /Mobile Model A/ })).toHaveAttribute("aria-pressed", "true")
      await expect(models.getByRole("button", { name: "Close", exact: true })).toHaveCount(0)
      await expect(models).toBeInViewport({ ratio: 1 })
      await expect(models).not.toHaveAttribute("data-transitioning")
      await expect
        .poll(() =>
          models.evaluate((element) => {
            const drawer = element.getBoundingClientRect()
            const search = element.querySelector('[data-component="text-input-v2"]')!.getBoundingClientRect()
            const row = element.querySelector('[data-component="settings-row"]')!.getBoundingClientRect()
            const searchClip = element.querySelector('[data-slot="mobile-panel-content"]')!.getBoundingClientRect()
            const rowClip = element.querySelector(".settings-models")!.getBoundingClientRect()

            return {
              searchStart: Math.round(search.left - drawer.left),
              searchEnd: Math.round(drawer.right - search.right),
              rowStart: Math.round(row.left - drawer.left),
              rowEnd: Math.round(drawer.right - row.right),
              searchClipStart: Math.round(search.left - searchClip.left),
              searchClipEnd: Math.round(searchClip.right - search.right),
              rowClipStart: Math.round(row.left - rowClip.left),
              rowClipEnd: Math.round(rowClip.right - row.right),
            }
          }),
        )
        .toEqual({
          searchStart: 12,
          searchEnd: 12,
          rowStart: 12,
          rowEnd: 12,
          searchClipStart: 12,
          searchClipEnd: 12,
          rowClipStart: 12,
          rowClipEnd: 12,
        })
      await expect(models.getByRole("button", { name: /Mobile Model A/ })).toHaveCSS("padding-inline-start", "12px")
      await expect(models.getByRole("button", { name: /Mobile Model A/ })).toHaveCSS("padding-block-start", "16px")
      await models.screenshot({ path: testInfo.outputPath("models.png") })
      await search.click()
      await expect(search).toBeFocused()
      await search.fill("no-matching-model")
      await expect(models.getByText("No model results", { exact: true })).toBeVisible()
      await search.fill("Mobile Model B")
      await expect(models.getByRole("button", { name: /Mobile Model A/ })).toHaveCount(0)
      await search.press("Enter")
      await expect(models).toBeHidden()
      await expect(model).toHaveText(paid ? "Mobile Model B" : "Mobile Model BFree")
      await expect(composer.getByRole("textbox", { name: "Prompt", exact: true })).toBeFocused()

      await model.click()
      await expect(search).toHaveValue("")
      await expect(models.locator('[data-slot="model-selector-drawer"]')).toBeFocused()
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
      await models.getByRole("button", { name: "Connect an integration", exact: true }).click()
      await expect(models).toBeHidden()
      const providers = page.getByRole("dialog", { name: "Integrations", exact: true })
      await expect(providers.getByRole("searchbox", { name: "Search providers", exact: true })).toBeFocused()
      await expect(page.getByRole("dialog")).toHaveCount(1)
    })
  }

  test(`desktop model button opens the model dialog in ${direction}`, async ({ page }) => {
    const { composer, model, variant, dialog } = await openDesktopPicker(page, direction)
    await variant.click()
    await page.getByRole("menuitemradio", { name: "high", exact: true }).click()
    await expect(variant).toHaveText("high")
    await expect(model).toHaveAttribute("data-control-type", "dialog")
    await model.click()
    await expect(dialog.getByRole("combobox", { name: "Search models", exact: true })).toBeFocused()
    await expect(page.getByRole("menu")).toHaveCount(0)
    await dialog.getByRole("option", { name: "OpenCode 3 models", exact: true }).click()
    await dialog.locator('[data-option-key="opencode:mobile-b"]').click()
    await expect(dialog).toBeHidden()
    await expect(model).toHaveText("Mobile Model B")
    await expect(page.locator('[data-slot="mobile-drawer-content"]')).toHaveCount(0)
    await expect(composer.getByRole("textbox", { name: "Prompt", exact: true })).toBeFocused()
  })

  test(`model dialog flyout applies a model and variant in ${direction}`, async ({ page }) => {
    const { model, variant, dialog } = await openDesktopPicker(page, direction)
    const flyout = dialog.locator('[data-slot="model-dialog-flyout"]')
    await model.click()
    await dialog.getByRole("option", { name: "OpenCode 3 models", exact: true }).click()
    await dialog.locator('[data-option-key="opencode:mobile-a"]').hover()
    await expect(flyout.getByRole("menuitemradio", { name: "balanced", exact: true })).toHaveAttribute(
      "aria-checked",
      "true",
    )
    await dialog.locator('[data-option-key="opencode:mobile-b"]').hover()
    await expect(flyout.getByText("OpenCode · 1M context", { exact: true })).toBeVisible()
    await expect(flyout.getByText("Text, Image, PDF, Tools", { exact: true })).toBeVisible()
    await flyout.getByRole("menuitemradio", { name: "max", exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect(model).toHaveText("Mobile Model B")
    await expect(variant).toHaveText("max")
  })

  test(`model dialog arrow keys choose a variant in the flyout in ${direction}`, async ({ page }) => {
    const { composer, model, variant, dialog } = await openDesktopPicker(page, direction)
    const search = dialog.getByRole("combobox", { name: "Search models", exact: true })
    const flyout = dialog.locator('[data-slot="model-dialog-flyout"]')
    const balanced = flyout.getByRole("menuitemradio", { name: "balanced", exact: true })
    const high = flyout.getByRole("menuitemradio", { name: "high", exact: true })
    const next = direction === "rtl" ? "ArrowLeft" : "ArrowRight"
    await model.click()
    await expect(search).toBeFocused()
    await search.press(next)
    // The forward arrow first opens the provider, then enters the highlighted model's flyout.
    await expect(balanced).toBeVisible()
    await search.press(next)
    await expect(balanced).toHaveAttribute("data-highlighted", "")
    await search.press("ArrowDown")
    await expect(high).toHaveAttribute("data-highlighted", "")
    // Escape leaves the menu first, then returns to the providers.
    await search.press("Escape")
    await expect(high).not.toHaveAttribute("data-highlighted")
    await expect(dialog).toBeVisible()
    await search.press("Escape")
    await expect(dialog.getByRole("listbox", { name: "Model providers", exact: true })).toBeVisible()
    await search.press("Escape")
    await expect(dialog).toBeHidden()
    await expect(variant).toHaveText("balanced")

    await model.click()
    await search.fill("Mobile Model A")
    // While searching, the forward arrow edits the query until the arrows have moved through the results.
    await search.press(next)
    await expect(search).toHaveValue("Mobile Model A")
    await expect(balanced).not.toHaveAttribute("data-highlighted")
    await search.press("ArrowDown")
    await search.press("ArrowUp")
    await search.press(next)
    await expect(balanced).toHaveAttribute("data-highlighted", "")
    await search.press("ArrowDown")
    await search.press("Enter")
    await expect(dialog).toBeHidden()
    await expect(model).toHaveText("Mobile Model A")
    await expect(variant).toHaveText("high")
    await expect(composer.getByRole("textbox", { name: "Prompt", exact: true })).toBeFocused()
  })

  test(`model shortcut opens the model dialog in ${direction}`, async ({ page }) => {
    const { composer, model, variant, dialog } = await openDesktopPicker(page, direction)
    const prompt = composer.getByRole("textbox", { name: "Prompt", exact: true })
    await prompt.fill("keep me")
    await prompt.press("ControlOrMeta+Quote")
    const search = dialog.getByRole("combobox", { name: "Search models", exact: true })
    const flyout = dialog.locator('[data-slot="model-dialog-flyout"]')
    await expect(search).toBeFocused()
    await search.press("Enter")
    await expect(dialog.getByRole("button", { name: "Back to providers", exact: true })).toBeVisible()
    await search.press(direction === "rtl" ? "ArrowLeft" : "ArrowRight")
    await expect(flyout.getByRole("menuitemradio", { name: "balanced", exact: true })).toHaveAttribute(
      "data-highlighted",
      "",
    )
    await search.press("ArrowDown")
    await search.press("Enter")
    await expect(dialog).toBeHidden()
    await expect(model).toHaveText("Mobile Model A")
    await expect(variant).toHaveText("high")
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

test("model dialog flyout follows the arrow keys, waits while one is held, and cools down after it closes", async ({
  page,
}) => {
  const { model, dialog } = await openDesktopPicker(page, "ltr")
  const flyout = dialog.locator('[data-slot="model-dialog-flyout"]')
  const search = dialog.getByRole("combobox", { name: "Search models", exact: true })
  const rowA = dialog.locator('[data-option-key="opencode:mobile-a"]')
  const rowB = dialog.locator('[data-option-key="opencode:mobile-b"]')
  const rowC = dialog.locator('[data-option-key="opencode:mobile-c"]')
  await model.click()
  await expect(search).toBeFocused()
  await search.press("Enter")
  await expect(flyout.getByRole("menuitemradio", { name: "balanced", exact: true })).toBeVisible()
  // See "tab preview opens cold" in tabs.spec.ts: pause at a fixed offset from an explicit install time.
  const start = Date.now()
  await page.clock.install({ time: start })
  await page.clock.pauseAt(start + 10_000)

  // A single press moves the flyout at once.
  await page.keyboard.down("ArrowDown")
  await expect(rowB).toHaveAttribute("data-active", "")
  await expect(flyout.getByRole("menuitemradio", { name: "max", exact: true })).toBeVisible()

  // A held key repeats: a model without variants has no flyout.
  await page.keyboard.down("ArrowDown")
  await page.keyboard.up("ArrowDown")
  await expect(rowC).toHaveAttribute("data-active", "")
  await expect(flyout).toHaveCount(0)
  await page.clock.runFor(200)
  await expect(flyout).toHaveCount(0)

  // A model without a flyout starts the normal opening delay for the next row.
  await rowB.hover()
  await page.clock.runFor(200)
  await expect(flyout.getByRole("menuitemradio", { name: "max", exact: true })).toBeVisible()

  // Once the flyout has been closed for a moment, the next row waits for the open delay again.
  await page.mouse.move(5, 5)
  await expect(flyout).toHaveCount(0)
  await page.clock.runFor(400)
  await rowA.hover()
  await expect(rowA).toHaveAttribute("data-active", "")
  await expect(flyout).toHaveCount(0)
  await page.clock.runFor(200)
  await expect(flyout.getByRole("menuitemradio", { name: "balanced", exact: true })).toBeVisible()
})

test("model dialog has no flyout for models without variants", async ({ page }) => {
  const { model, dialog } = await openDesktopPicker(page, "ltr")
  const flyout = dialog.locator('[data-slot="model-dialog-flyout"]')
  await model.click()
  await dialog.getByRole("option", { name: "OpenCode 3 models", exact: true }).click()
  await dialog.locator('[data-option-key="opencode:mobile-c"]').hover()
  await expect(dialog.locator('[data-option-key="opencode:mobile-c"]')).toHaveAttribute("data-active", "")
  await expect(flyout).toHaveCount(0)
})

test("thinking switch restores the level after reopening and sends off", async ({ page }) => {
  const { composer, model, dialog } = await openDesktopPicker(page, "ltr")
  const flyout = dialog.locator('[data-slot="model-dialog-flyout"]')
  const row = dialog.locator('[data-option-key="opencode:mobile-b"]')
  await model.click()
  await dialog.getByRole("option", { name: "OpenCode 3 models", exact: true }).click()
  await row.hover()
  await flyout.getByRole("menuitemradio", { name: "max", exact: true }).click()
  await expect(dialog).toBeHidden()
  await model.click()
  await dialog.getByRole("option", { name: "OpenCode 3 models", exact: true }).click()
  await row.hover()
  const thinking = flyout.getByRole("menuitemcheckbox", { name: "Thinking", exact: true })
  await expect(thinking).toHaveAttribute("aria-checked", "true")
  await thinking.click()
  await expect(row).toContainText("Off")
  await expect(flyout.getByRole("menuitemradio")).toHaveCount(0)
  await page.keyboard.press("Escape")
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  await model.click()
  await dialog.getByRole("option", { name: "OpenCode 3 models", exact: true }).click()
  await row.hover()
  await expect(thinking).toHaveAttribute("aria-checked", "false")
  await thinking.click()
  await expect(row).toContainText("max")
  await expect(flyout.getByRole("menuitemradio", { name: "max", exact: true })).toHaveAttribute("aria-checked", "true")
  await thinking.click()
  await expect(row).toContainText("Off")
  await page.keyboard.press("Escape")
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  const prompt = composer.getByRole("textbox", { name: "Prompt", exact: true })
  await prompt.fill("Check thinking")

  const request = page.waitForRequest(
    (item) => item.method() === "POST" && new URL(item.url()).pathname === `/api/session/${fixture.targetID}/prompt`,
  )

  await prompt.press("Enter")

  expect((await request).postDataJSON()).toMatchObject({ metadata: { model: { modelID: "mobile-b", variant: "none" } } })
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
  await expect(dialog.getByRole("button", { name: "Connect an integration", exact: true })).toBeFocused()
  await page.keyboard.press("Tab")
  await expect(manage).toBeFocused()
  await manage.press("Enter")
  await expect(page.getByRole("dialog", { name: "Manage models", exact: true })).toBeVisible()
  await expect(model).toHaveText("Mobile Model A")
})

test.describe("touch composer pickers", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test("model and default variant open with one tap", async ({ page }) => {
    await openPickerSession(page, "ltr", true)
    expect(await page.evaluate(() => matchMedia("(hover: none)").matches)).toBe(true)
    const composer = page.locator('[data-component="composer"]')
    const variant = composer.getByRole("button", { name: "Choose model variant", exact: true })
    await variant.tap()
    const variants = page.getByRole("dialog", { name: "Choose model variant", exact: true })
    await variants.getByRole("button", { name: "default", exact: true }).tap()
    await expect(variants).toBeHidden()
    await expect(variant).toHaveText("default")
    await page.touchscreen.tap(5, 300)
    await expect(variant).toHaveCSS("pointer-events", "auto")
    await expect(variant).toHaveCSS("opacity", "1")
    await variant.tap()
    await expect(variants).toBeVisible()
    await expect
      .poll(() => variants.evaluate((element) => new DOMMatrixReadOnly(getComputedStyle(element).transform).m42))
      .toBe(0)
    await page.locator('[data-slot="mobile-drawer-overlay"]').tap({ position: { x: 10, y: 10 } })
    await expect(variants).toBeHidden()

    await composer.locator('[data-action="composer-model"]').tap()
    const models = page.getByRole("dialog", { name: "Select model", exact: true })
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
