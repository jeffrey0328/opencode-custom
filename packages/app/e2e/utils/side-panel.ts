import { expect, type Locator, type Page } from "@playwright/test"
import { base64Encode } from "@opencode/util/encode"

/** Opens the side panel's "Open file" launcher tab from the new tab view the strip's + opens. */
export async function openFileLauncher(panel: Locator) {
  await panel.getByRole("button", { name: "Add tab", exact: true }).click()
  await panel.getByRole("button", { name: /^Open file/ }).click()
}

/** Opens the file browser with its shortcut: it reuses the selected launcher, else opens another. */
export async function browseFiles(page: Page) {
  await page.keyboard.press("Control+Alt+P")
}

/** Opens the Review tab from the launcher an empty side panel lists. */
export async function openReviewLauncher(panel: Locator) {
  await panel.getByRole("button", { name: /^Review/ }).click()
}

/** The session keys whose side strips the stored layout holds, in stored order, once the app has saved them. */
export function storedStrips(page: Page) {
  return page.evaluate((): string[] => {
    const layout: { sessionTabs?: Record<string, { all: string[] }> } = JSON.parse(localStorage.getItem("opencode.global.dat:layout") ?? "{}")

    return Object.keys(layout.sessionTabs ?? {})
  })
}

/** Storage that restores the Review tab, selected, in each session's side strip, as the app writes it. */
export function reviewTabs(directory: string, ...sessions: string[]) {
  return {
    "opencode.global.dat:layout": {
      sessionTabs: Object.fromEntries(
        sessions.map((id) => [
          `local\u0000${base64Encode(directory)}/${id}`,
          { all: ["review:changes"], active: "review:changes" },
        ]),
      ),
    },
  }
}

/** Opens or closes the session's side region with the review command, the header button's replacement. */
export async function toggleReview(page: Page) {
  // The session or draft screen registers the command as it mounts.
  await expect(page.locator("[data-session-title], [data-component=new-session]").first()).toBeVisible()
  await page.keyboard.press("ControlOrMeta+Shift+R")
}

/** The side region reports itself open. */
export async function expectReviewOpened(page: Page) {
  await expect(page.locator("#review-panel")).toHaveAttribute("aria-hidden", "false")
}

/** The side region reports itself closed, or has not mounted yet. */
export async function expectReviewClosed(page: Page) {
  await expect
    .poll(async () => {
      const panel = page.locator("#review-panel")

      return (await panel.count()) === 0 ? "absent" : await panel.getAttribute("aria-hidden")
    })
    .not.toBe("false")
}
