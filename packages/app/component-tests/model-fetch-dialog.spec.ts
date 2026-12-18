import { expect, test } from "../../lab/playwright/test"

test("scrolls the entire list and preserves selections when searching", async ({ page, mount }) => {
  await page.setViewportSize({ width: 390, height: 560 })
  await mount("app-settings-fetched-models--default")
  const dialog = page.getByRole("dialog", { name: "Fetched models" })
  const list = dialog.locator('[data-slot="menu-scroll-viewport"]')
  const search = dialog.getByRole("searchbox", { name: "Search models" })

  await expect(dialog.getByRole("checkbox")).toHaveCount(23)
  await expect(dialog.getByRole("button", { name: /page/i })).toHaveCount(0)
  await expect(dialog.getByRole("checkbox", { name: /model-01/ })).toBeDisabled()
  await dialog.getByRole("checkbox", { name: /model-02/ }).check()
  const tags = dialog.locator('[data-component="tag"]')
  await expect(tags).toHaveText(["Example 02"])
  await list.hover()
  await page.mouse.wheel(0, 5000)
  await expect(dialog.getByRole("checkbox", { name: /model-23/ })).toBeInViewport()
  await dialog.getByRole("checkbox", { name: /model-23/ }).check()
  await expect(tags).toHaveText(["Example 02", "Example 23"])
  await search.fill("EXAMPLE")
  await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBe(0)
  await expect(dialog.getByRole("checkbox", { name: /model-02/ })).toBeChecked()
  await search.fill("MODEL-23")
  await expect(dialog.getByRole("checkbox", { name: /model-23/ })).toBeChecked()
  await expect(tags).toHaveText(["Example 02", "Example 23"])
  await dialog.getByRole("checkbox", { name: /model-23/ }).uncheck()
  await expect(tags).toHaveText(["Example 02"])
  await search.fill("not-found")
  await expect(dialog.getByText("No model results")).toBeVisible()
  await search.clear()
  await expect(dialog.getByRole("checkbox")).toHaveCount(23)
  await dialog.getByRole("button", { name: "Add selected" }).click()
  await expect(dialog).toBeHidden()
})

test("keyboard reaches the last model in a short desktop window", async ({ page, mount }) => {
  await page.setViewportSize({ width: 1280, height: 400 })
  await mount("app-settings-fetched-models--default")
  const dialog = page.getByRole("dialog", { name: "Fetched models" })
  const search = dialog.getByRole("searchbox", { name: "Search models" })
  await search.focus()

  for (let index = 0; index < 22; index++) await page.keyboard.press("Tab")

  await expect(dialog.getByRole("checkbox", { name: /model-23/ })).toBeFocused()
  await expect(dialog.getByRole("checkbox", { name: /model-23/ })).toBeInViewport()
  await page.keyboard.press("Space")
  await search.focus()
  await page.keyboard.press("Shift+Tab")
  await expect(dialog.getByRole("button", { name: "Add selected" })).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(dialog).toBeHidden()
})

test("searches mixed-direction model names and identifiers in Arabic", async ({ page, mount }) => {
  await mount("app-settings-fetched-models--default", { globals: { locale: "ar", direction: "rtl" } })
  const dialog = page.getByRole("dialog", { name: "Fetched models" })
  const search = dialog.getByRole("searchbox", { name: "البحث عن نماذج" })

  await search.fill("نموذج")
  await expect(dialog.getByRole("checkbox", { name: /model-22/ })).toBeVisible()
  await search.fill("MODEL-22")
  await dialog.getByRole("checkbox", { name: /model-22/ }).check()
  await expect(dialog.getByRole("button", { name: "Add selected" })).toBeEnabled()
})

test("many selected labels keep the search and list usable in a short window", async ({ page, mount }) => {
  await page.setViewportSize({ width: 390, height: 560 })
  await mount("app-settings-fetched-models--default")
  const dialog = page.getByRole("dialog", { name: "Fetched models" })
  const boxes = dialog.getByRole("checkbox")

  for (let index = 1; index < 23; index++) await boxes.nth(index).check()

  await expect(dialog.locator('[data-component="tag"]')).toHaveCount(22)
  await expect(dialog.getByRole("searchbox", { name: "Search models" })).toBeInViewport()
  await expect(dialog.getByRole("button", { name: "Add selected" })).toBeInViewport()
  await expect(boxes.nth(22)).toBeInViewport()
  const tags = dialog.locator('[data-component="tag"]').nth(0).locator("..")
  expect(await tags.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)
})

test.describe("touch scrolling", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 560 } })

  test("reaches the final model by swiping", async ({ page, mount }) => {
    await mount("app-settings-fetched-models--default")
    const dialog = page.getByRole("dialog", { name: "Fetched models" })
    const list = dialog.locator('[data-slot="menu-scroll-viewport"]')
    const box = await list.boundingBox()

    if (!box) throw new Error("List is not visible")

    const cdp = await page.context().newCDPSession(page)

    for (let index = 0; index < 8; index++) {
      const x = box.x + box.width / 2
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x, y: box.y + box.height - 30 }],
      })
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: box.y + 30 }] })
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
    }

    await expect(dialog.getByRole("checkbox", { name: /model-23/ })).toBeInViewport()
    await dialog.getByRole("checkbox", { name: /model-23/ }).tap()
    await expect(dialog.getByRole("button", { name: "Add selected" })).toBeEnabled()
  })
})
