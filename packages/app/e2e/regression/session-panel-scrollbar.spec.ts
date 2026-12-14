import { expect, test } from "@playwright/test"
import { expectReviewClosed, expectReviewOpened, toggleReview } from "../utils/side-panel"
import { setupTimeline } from "../utils/timeline"

for (const reducedMotion of [false, true]) {
  test(`suppresses the scrollbar from toggle press until timeline interaction (reduced motion: ${reducedMotion})`, async ({
    page,
  }) => {
    await setupTimeline(page, { seedHistory: true, reducedMotion })
    const scroll = page.locator('[data-slot="session-timeline-scroll"]')
    const viewport = scroll.locator(".scroll-view__viewport")
    const thumb = page.locator('[data-slot="session-timeline-visible"] .scroll-view__thumb')
    const presence = page.locator('[data-slot="session-side-panel-presence"]')
    await expect(thumb).toHaveCount(1)
    await scroll.hover()
    await expect(thumb).toHaveAttribute("data-visible", "true")
    await expect(thumb).toHaveCSS("visibility", "visible")

    // The close button now lives in the panel's strip, so a press always closes it; the command opens it again.
    await toggleReview(page)
    await expectReviewOpened(page)
    await expect(presence).toHaveCSS("transform", "none")

    const close = page.locator('#review-panel button[aria-label="Close workspace"]')
    await close.hover()
    await page.mouse.down()
    await expect(thumb).toHaveCSS("visibility", "hidden")
    await page.mouse.up()
    await expectReviewClosed(page)
    // A settled close keeps the side region mounted and skips its contents.
    await expect(presence).toHaveCSS("content-visibility", "hidden")

    await expect(thumb).toHaveCSS("visibility", "hidden")
    // Late scroll anchoring must not bring the thumb back after the panel has settled.
    await viewport.evaluate(
      (element) =>
        new Promise<void>((resolve) => {
          element.addEventListener("scroll", () => resolve(), { once: true })
          element.scrollTop += element.scrollTop > 0 ? -1 : 1
        }),
    )
    await expect(thumb).toHaveCSS("visibility", "hidden")
    await scroll.hover()
    await expect(thumb).toHaveAttribute("data-visible", "true")
    await expect(thumb).toHaveCSS("visibility", "visible")
  })
}
