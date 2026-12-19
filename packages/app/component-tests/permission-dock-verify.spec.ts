import type { Page } from "@playwright/test"
import { expect, test } from "../../lab/playwright/test"

const LONG_COMMAND =
  'git add packages/app/src/session/requests/session-permission-dock.tsx packages/app/src/session/requests/session-permission-dock.css packages/app/src/runtime/i18n/en.ts packages/core/src/permission.ts packages/schema/src/permission.ts packages/app/src/session/requests/permission-machine.ts && git commit -m "feat(app): preview long permission details and add conversation-scoped approval" && git push origin opencode/permission-preview'

const LABELS = ["Allow once", "Allow in this conversation", "Allow always", "Deny"]

const popover = (page: Page) => page.locator('[data-slot="permission-new-detail-popover"]')

const trigger = (page: Page) => page.locator('[data-slot="permission-new-detail-trigger"]').first()

const confirm = (page: Page) => page.getByRole("button", { name: "Confirm", exact: true })

const decisions = (page: Page) => page.getByTestId("decisions")

const radios = (page: Page) => page.locator('[data-slot="permission-new-options"] [role="radio"]')

test("long command keeps a short clamped preview and hovering the mouse shows the full command", async ({
  mount,
  page,
}) => {
  await mount("session-permission-dock-verify--saveable")

  const preview = page.locator('[data-slot="permission-new-detail-preview"]').first()
  await expect(preview).toHaveText(LONG_COMMAND)
  await page.evaluate(() => document.fonts.ready.then(() => undefined))

  const clipped = await preview.evaluate((el) => ({
    clientHeight: el.clientHeight,
    scrollHeight: el.scrollHeight,
    lineClamp: getComputedStyle(el).webkitLineClamp,
  }))

  expect(clipped.lineClamp).toBe("3")
  expect(clipped.scrollHeight).toBeGreaterThan(clipped.clientHeight)
  await expect(popover(page)).toHaveCount(0)

  await trigger(page).hover()
  await expect(popover(page)).toBeVisible()
  await expect(popover(page)).toHaveAttribute("data-floating-overlay", "")
  await expect(trigger(page)).toHaveAttribute("aria-expanded", "true")
  await expect(popover(page).locator('[data-slot="permission-new-detail-full"] code')).toHaveText(LONG_COMMAND)

  // Moving into the popover keeps it open past the trigger's close delay.
  await popover(page).hover()
  await page.waitForTimeout(350)
  await expect(popover(page)).toBeVisible()

  // Leaving both closes it.
  await page.mouse.move(4, 4)
  await expect(popover(page)).toHaveCount(0)
  await expect(trigger(page)).toHaveAttribute("aria-expanded", "false")
})

test("a slow pointer crossing from the trigger into the popover keeps it open", async ({ mount, page }) => {
  await mount("session-permission-dock-verify--saveable")
  await trigger(page).hover()
  await expect(popover(page)).toBeVisible()

  const triggerBox = await trigger(page).boundingBox()
  const popoverBox = await popover(page).boundingBox()

  if (!triggerBox || !popoverBox) throw new Error("missing trigger or popover box")

  const from = { x: triggerBox.x + triggerBox.width / 2, y: triggerBox.y + 2 }
  const to = { x: popoverBox.x + popoverBox.width / 2, y: popoverBox.y + popoverBox.height - 2 }
  const steps = 8

  // Cross the gap slower than the old 160ms close timer: the pointer must stay in the safety zone the whole way.
  for (let step = 1; step <= steps; step++) {
    await page.mouse.move(from.x + ((to.x - from.x) * step) / steps, from.y + ((to.y - from.y) * step) / steps)
    await page.waitForTimeout(70)
    await expect(popover(page)).toBeVisible()
  }

  await popover(page).hover()
  await page.waitForTimeout(350)
  await expect(popover(page)).toBeVisible()

  await page.mouse.move(4, 4)
  await expect(popover(page)).toHaveCount(0)
})

test("hovering the full command does not move keyboard focus", async ({ mount, page }) => {
  await mount("session-permission-dock-verify--saveable")
  const keep = radios(page).nth(0)
  await keep.focus()
  await expect(keep).toBeFocused()

  await trigger(page).hover()
  await expect(popover(page)).toBeVisible()
  await expect(keep).toBeFocused()

  await page.mouse.move(4, 4)
  await expect(popover(page)).toHaveCount(0)
  await expect(keep).toBeFocused()
})

test("the full command popover scrolls when the text is taller than its limit", async ({ mount, page }) => {
  await mount("session-permission-dock-verify--very-long")
  await trigger(page).click()
  await expect(popover(page)).toBeVisible()

  const full = popover(page).locator('[data-slot="permission-new-detail-full"]')
  await expect(full).toHaveAttribute("data-scrollable", "")

  const overflow = await full.evaluate((el) => ({
    overflowY: getComputedStyle(el).overflowY,
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }))

  expect(overflow.overflowY).toBe("auto")
  expect(overflow.scrollHeight).toBeGreaterThan(overflow.clientHeight)

  const scrolled = await full.evaluate((el) => {
    el.scrollTop = el.scrollHeight

    return el.scrollTop
  })

  expect(scrolled).toBeGreaterThan(0)
})

test("click and keyboard expand the full command and Escape closes it", async ({ mount, page }) => {
  await mount("session-permission-dock-verify--saveable")
  const open = trigger(page)

  await open.click()
  await expect(popover(page)).toBeVisible()
  await expect(open).toHaveAttribute("aria-expanded", "true")
  await expect(popover(page).locator('[data-slot="permission-new-detail-full"] code')).toHaveText(LONG_COMMAND)

  // While the pointer rests on the trigger a click keeps it open; Escape closes it.
  await page.keyboard.press("Escape")
  await expect(popover(page)).toHaveCount(0)
  await expect(open).toHaveAttribute("aria-expanded", "false")

  // Keyboard focus toggles it with Enter, and Escape closes it and returns focus to the trigger.
  await open.focus()
  await page.keyboard.press("Enter")
  await expect(popover(page)).toBeVisible()
  await expect(open).toHaveAttribute("aria-expanded", "true")

  await page.keyboard.press("Enter")
  await expect(popover(page)).toHaveCount(0)
  await expect(open).toHaveAttribute("aria-expanded", "false")
  await expect(open).toBeFocused()

  await page.keyboard.press("Enter")
  await expect(popover(page)).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(popover(page)).toHaveCount(0)
  await expect(open).toHaveAttribute("aria-expanded", "false")
  await expect(open).toBeFocused()
})

test("Space opens the full command and Escape returns focus to the trigger", async ({ mount, page }) => {
  await mount("session-permission-dock-verify--saveable")
  const open = trigger(page)
  await open.focus()
  await page.keyboard.press("Space")
  await expect(popover(page)).toBeVisible()
  await expect(open).toHaveAttribute("aria-expanded", "true")

  await page.keyboard.press("Escape")
  await expect(popover(page)).toHaveCount(0)
  await expect(open).toHaveAttribute("aria-expanded", "false")
  await expect(open).toBeFocused()
})

test("the popover close button closes the full command", async ({ mount, page }) => {
  await mount("session-permission-dock-verify--saveable")
  const open = trigger(page)

  await open.click()
  await expect(popover(page)).toBeVisible()
  await popover(page).getByRole("button", { name: "Close", exact: true }).click()
  await expect(popover(page)).toHaveCount(0)
  await expect(open).toHaveAttribute("aria-expanded", "false")
})

test("tool input lines preview and expand like shell resources", async ({ mount, page }) => {
  await mount("session-permission-dock-verify--saveable-input")
  const triggers = page.locator('[data-slot="permission-new-detail-trigger"]')

  await expect(triggers).toHaveCount(3)
  const line = triggers.nth(1)
  await expect(line.locator('[data-slot="permission-new-detail-preview"]')).toHaveText(`command: ${LONG_COMMAND}`)

  await line.click()
  await expect(popover(page)).toBeVisible()
  await expect(popover(page).locator('[data-slot="permission-new-detail-full"] code')).toHaveText(
    `command: ${LONG_COMMAND}`,
  )
})

test.describe("touch", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })

  test("tapping expands the full command on a touch screen", async ({ mount, page }) => {
    await mount("session-permission-dock-verify--saveable")
    const open = trigger(page)

    expect(await page.evaluate(() => matchMedia("(hover: none)").matches)).toBe(true)
    await open.tap()
    await expect(popover(page)).toBeVisible()
    await expect(open).toHaveAttribute("aria-expanded", "true")
    await expect(popover(page).locator('[data-slot="permission-new-detail-full"] code')).toHaveText(LONG_COMMAND)

    await open.tap()
    await expect(popover(page)).toHaveCount(0)
    await expect(open).toHaveAttribute("aria-expanded", "false")
  })
})

test("saveable request offers once, conversation, always and deny and reports each reply", async ({ mount, page }) => {
  await mount("session-permission-dock-verify--saveable")

  await expect(radios(page)).toHaveText(LABELS)

  for (const radio of await radios(page).all()) await expect(radio).toBeEnabled()

  const descriptions = page.locator('[data-slot="permission-new-scope"]')
  await expect(descriptions).toHaveText([
    "Permission applies only to this request.",
    "Allow matching requests in this conversation only",
    "Allow running this kind of command from now on",
    "Do not run the command",
  ])
  await expect(page.locator('[data-slot="permission-new-save"] code')).toHaveText([
    "git add *",
    "git commit *",
    "git push *",
  ])

  await expect(confirm(page)).toBeDisabled()

  for (const index of [0, 1, 2, 3]) {
    await radios(page).nth(index).click()
    await expect(radios(page).nth(index)).toHaveAttribute("aria-checked", "true")
    await expect(confirm(page)).toBeEnabled()
    await confirm(page).click()
    await expect(decisions(page)).toHaveText(decisionsText(index))
  }
})

function decisionsText(index: number) {
  return ["once", "once, session", "once, session, always", "once, session, always, reject"][index]
}

test("unsaveable request disables conversation and always and still allows once or deny", async ({ mount, page }) => {
  await mount("session-permission-dock-verify--unsaveable")

  await expect(radios(page)).toHaveText(LABELS)
  await expect(radios(page).nth(0)).toBeEnabled()
  await expect(radios(page).nth(1)).toBeDisabled()
  await expect(radios(page).nth(2)).toBeDisabled()
  await expect(radios(page).nth(3)).toBeEnabled()

  await expect(page.locator('[data-slot="permission-new-scope"]')).toHaveText([
    "Permission applies only to this request.",
    "This request cannot be approved beyond one use",
    "This request cannot be approved beyond one use",
    "Do not run the command",
  ])
  await expect(page.locator('[data-slot="permission-new-save"]')).toHaveCount(0)
  await expect(confirm(page)).toBeDisabled()

  // Disabled choices cannot be picked.
  await radios(page).nth(1).click({ force: true })
  await radios(page).nth(2).click({ force: true })
  await expect(radios(page).nth(1)).toHaveAttribute("aria-checked", "false")
  await expect(radios(page).nth(2)).toHaveAttribute("aria-checked", "false")
  await expect(confirm(page)).toBeDisabled()

  await radios(page).nth(0).click()
  await confirm(page).click()
  await expect(decisions(page)).toHaveText("once")

  await radios(page).nth(3).click()
  await confirm(page).click()
  await expect(decisions(page)).toHaveText("once, reject")
})

test("unsaveable request styles disabled choices and blocks hover, click and keyboard selection", async ({
  mount,
  page,
}) => {
  await mount("session-permission-dock-verify--unsaveable")
  const choices = page.locator('[data-slot="permission-new-choice"]')
  const once = radios(page).nth(0)
  const session = radios(page).nth(1)
  const always = radios(page).nth(2)
  const deny = radios(page).nth(3)
  const confirmButton = confirm(page)

  const styles = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLButtonElement>('[data-slot="permission-new-options"] [role="radio"]')].map(
      (button) => {
        const choice = button.closest<HTMLElement>('[data-slot="permission-new-choice"]')
        const radio = button.querySelector<HTMLElement>('[data-slot="permission-new-radio"]')

        if (!choice || !radio) throw new Error("missing permission choice elements")

        return {
          color: getComputedStyle(button).color,
          cursor: getComputedStyle(button).cursor,
          radioBorderColor: getComputedStyle(radio).borderTopColor,
          choiceCursor: getComputedStyle(choice).cursor,
        }
      },
    ),
  )

  expect(styles[1].color).not.toBe(styles[0].color)
  expect(styles[2].color).not.toBe(styles[0].color)
  expect(styles[1].color).toBe(styles[2].color)
  expect(styles[3].color).toBe(styles[0].color)
  expect(styles[1].radioBorderColor).not.toBe(styles[0].radioBorderColor)
  expect(styles[2].radioBorderColor).not.toBe(styles[0].radioBorderColor)
  expect(styles[1].cursor).toBe("not-allowed")
  expect(styles[2].cursor).toBe("not-allowed")
  expect(styles[1].choiceCursor).toBe("not-allowed")
  expect(styles[2].choiceCursor).toBe("not-allowed")
  expect(styles[0].cursor).not.toBe("not-allowed")
  expect(styles[3].cursor).not.toBe("not-allowed")

  const background = (index: number) =>
    choices.nth(index).evaluate((element) => getComputedStyle(element).backgroundColor)

  const disabledResting = await background(1)
  await choices.nth(1).hover()
  expect(await choices.nth(1).evaluate((element) => element.matches(":hover"))).toBe(true)
  expect(await background(1)).toBe(disabledResting)
  expect(await background(2)).toBe(disabledResting)

  const enabledResting = await background(0)
  await choices.nth(0).hover()
  expect(await background(0)).not.toBe(enabledResting)
  await page.mouse.move(4, 4)

  // Disabled choices ignore forced clicks and keyboard activation.
  await session.click({ force: true })
  await always.click({ force: true })
  await once.focus()
  await page.keyboard.press("Tab")
  await expect(deny).toBeFocused()
  await page.keyboard.press("Shift+Tab")
  await expect(once).toBeFocused()

  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  })
  await session.evaluate((element) => {
    if (element instanceof HTMLElement) element.focus()
  })
  expect(await session.evaluate((element) => document.activeElement === element)).toBe(false)
  await page.keyboard.press("Space")
  await page.keyboard.press("Enter")
  await expect(session).toHaveAttribute("aria-checked", "false")
  await expect(always).toHaveAttribute("aria-checked", "false")
  await expect(confirmButton).toBeDisabled()

  await once.focus()
  await page.keyboard.press("Space")
  await expect(once).toHaveAttribute("aria-checked", "true")
  await expect(confirmButton).toBeEnabled()
})

test("an empty save list disables conversation and always too", async ({ mount, page }) => {
  await mount("session-permission-dock-verify--empty-save")

  await expect(radios(page)).toHaveText(LABELS)
  await expect(radios(page).nth(0)).toBeEnabled()
  await expect(radios(page).nth(1)).toBeDisabled()
  await expect(radios(page).nth(2)).toBeDisabled()
  await expect(radios(page).nth(3)).toBeEnabled()
  await expect(page.locator('[data-slot="permission-new-scope"]')).toHaveText([
    "Permission applies only to this request.",
    "This request cannot be approved beyond one use",
    "This request cannot be approved beyond one use",
    "Do not run the command",
  ])
  await expect(page.locator('[data-slot="permission-new-save"]')).toHaveCount(0)
})

test("a disconnected request never confirms a choice", async ({ mount, page }) => {
  await mount("session-permission-dock-verify--disconnected")

  await radios(page).nth(0).click()
  await expect(radios(page).nth(0)).toHaveAttribute("aria-checked", "true")
  await expect(confirm(page)).toBeDisabled()
  await expect(decisions(page)).toHaveText("")
})

test("classic dock offers the same four choices and disables save choices when unsaveable", async ({ mount, page }) => {
  await mount("session-permission-dock-verify--classic-saveable")
  const classicRadios = page.locator('[data-slot="permission-options"] [role="radio"]')

  await expect(classicRadios).toHaveText(LABELS)

  for (const radio of await classicRadios.all()) await expect(radio).toBeEnabled()

  await expect(classicRadios.nth(1)).toHaveAttribute("title", "Allow matching requests in this conversation only")
  await expect(classicRadios.nth(2)).toHaveAttribute("title", "Allow running this kind of command from now on")

  for (const index of [0, 1, 2, 3]) {
    await classicRadios.nth(index).click()
    await expect(confirm(page)).toBeEnabled()
    await confirm(page).click()
    await expect(decisions(page)).toHaveText(decisionsText(index))
  }
})

test("classic dock disables conversation and always for an unsaveable request", async ({ mount, page }) => {
  await mount("session-permission-dock-verify--classic-unsaveable")
  const classicRadios = page.locator('[data-slot="permission-options"] [role="radio"]')

  await expect(classicRadios).toHaveText(LABELS)
  await expect(classicRadios.nth(0)).toBeEnabled()
  await expect(classicRadios.nth(1)).toBeDisabled()
  await expect(classicRadios.nth(2)).toBeDisabled()
  await expect(classicRadios.nth(3)).toBeEnabled()

  await classicRadios.nth(1).click({ force: true })
  await expect(classicRadios.nth(1)).toHaveAttribute("aria-checked", "false")
  await expect(confirm(page)).toBeDisabled()

  await classicRadios.nth(0).click()
  await confirm(page).click()
  await expect(decisions(page)).toHaveText("once")
})

test("classic dock does not confirm while disconnected", async ({ mount, page }) => {
  await mount("session-permission-dock-verify--classic-disconnected")
  const classicRadios = page.locator('[data-slot="permission-options"] [role="radio"]')

  await classicRadios.nth(0).click()
  await expect(classicRadios.nth(0)).toHaveAttribute("aria-checked", "true")
  await expect(confirm(page)).toBeDisabled()
  await expect(decisions(page)).toHaveText("")
})

test("at 1280x800 the three-line preview keeps its height and every approval option stays visible", async ({
  mount,
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await mount("session-permission-dock-verify--saveable")
  await page.evaluate(() => document.fonts.ready.then(() => undefined))

  const layout = await page.evaluate(() => {
    const card = document.querySelector<HTMLElement>('[data-component="dock-prompt"][data-kind="permission"]')
    const detail = document.querySelector<HTMLElement>('[data-slot="permission-new-detail"]')
    const preview = document.querySelector<HTMLElement>('[data-slot="permission-new-detail-preview"]')

    if (!card || !detail || !preview) throw new Error("missing permission dock elements")

    const options = [...document.querySelectorAll('[data-slot="permission-new-options"] [role="radio"]')].map(
      (element) => {
        const rect = element.getBoundingClientRect()

        return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, height: rect.height }
      },
    )

    const cardRect = card.getBoundingClientRect()

    return {
      detailHeight: detail.getBoundingClientRect().height,
      detailScrollHeight: detail.scrollHeight,
      previewHeight: preview.getBoundingClientRect().height,
      previewScrollHeight: preview.scrollHeight,
      previewClientHeight: preview.clientHeight,
      card: { top: cardRect.top, bottom: cardRect.bottom, left: cardRect.left, right: cardRect.right },
      options,
      viewport: { width: innerWidth, height: innerHeight },
    }
  })

  // The detail box needs room for all three preview lines (48px of text plus 16px padding) instead of being squeezed.
  expect(layout.detailHeight).toBeGreaterThanOrEqual(60)
  expect(layout.previewHeight).toBeGreaterThanOrEqual(44)
  expect(layout.previewScrollHeight).toBeGreaterThan(layout.previewClientHeight)

  // The options remain inside the card and inside the viewport.
  expect(layout.options).toHaveLength(4)

  for (const option of layout.options) {
    expect(option.height).toBeGreaterThanOrEqual(20)
    expect(option.top).toBeGreaterThanOrEqual(layout.card.top)
    expect(option.bottom).toBeLessThanOrEqual(layout.card.bottom)
    expect(option.top).toBeGreaterThanOrEqual(0)
    expect(option.bottom).toBeLessThanOrEqual(layout.viewport.height)
    expect(option.left).toBeGreaterThanOrEqual(0)
    expect(option.right).toBeLessThanOrEqual(layout.viewport.width)
  }
})

test.describe("narrow screen", () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test("the card and its full command popover fit a narrow screen", async ({ mount, page }) => {
    await mount("session-permission-dock-verify--saveable")
    await page.evaluate(() => document.fonts.ready.then(() => undefined))

    const narrow = await page.evaluate(() => {
      const card = document.querySelector<HTMLElement>('[data-component="dock-prompt"][data-kind="permission"]')
      const detail = document.querySelector<HTMLElement>('[data-slot="permission-new-detail"]')

      if (!card || !detail) throw new Error("missing permission dock elements")

      const rect = card.getBoundingClientRect()

      return {
        card: { left: rect.left, right: rect.right, width: rect.width },
        detailHeight: detail.getBoundingClientRect().height,
        viewportWidth: innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
      }
    })

    expect(narrow.card.left).toBeGreaterThanOrEqual(0)
    expect(narrow.card.right).toBeLessThanOrEqual(narrow.viewportWidth)
    expect(narrow.scrollWidth).toBeLessThanOrEqual(narrow.viewportWidth)
    expect(narrow.detailHeight).toBeGreaterThanOrEqual(60)

    await trigger(page).click()
    await expect(popover(page)).toBeVisible()
    const box = await popover(page).boundingBox()

    if (!box) throw new Error("missing popover box")
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(390)

    for (const radio of await radios(page).all()) await expect(radio).toBeVisible()
  })
})
