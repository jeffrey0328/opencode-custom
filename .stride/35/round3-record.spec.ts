import { expect, test } from "@playwright/test"
import { mkdirSync } from "node:fs"
import { seed } from "../utils/app"
import { fixture, mockStressTimeline } from "../utils/session-fixture"
import { toggleReview } from "../utils/side-panel"

test.use({ serviceWorkers: "block", video: "on" })
test.describe.configure({ mode: "serial" })

const OUT = "../../.stride/35/round3"
mkdirSync(OUT, { recursive: true })

const files = {
  fileList: () => [
    { name: "README.md", path: "README.md", absolute: `${fixture.directory}/README.md`, type: "file", ignored: false },
    { name: "src", path: "src", absolute: `${fixture.directory}/src`, type: "directory", ignored: false },
    { name: "src/app.ts", path: "src/app.ts", absolute: `${fixture.directory}/src/app.ts`, type: "file", ignored: false },
    { name: "src/notes.md", path: "src/notes.md", absolute: `${fixture.directory}/src/notes.md`, type: "file", ignored: false },
  ],
  fileContent: () => ({ type: "text", content: "# Panel\n\nA short document used by the style probe." }),
}

test("demo side card and full-page overlay", async ({ page }) => {
  await page.setViewportSize({ width: 1286, height: 852 })
  await mockStressTimeline(page, files)
  await seed(page, { usedProjects: { local: [fixture.project.id] } })
  await page.goto(`/e2e/utils/windows-menu.html?server=${encodeURIComponent(fixture.serverKey)}`)
  await expect(page.locator('[data-component="new-session"]')).toBeVisible()
  await page.waitForTimeout(900)
  await page.screenshot({ path: `${OUT}/19-home-side-card.png` })

  await toggleReview(page)
  const panel = page.locator("#review-panel")
  await expect(panel).toBeVisible()
  await page.waitForTimeout(900)
  await page.screenshot({ path: `${OUT}/20-side-chooser.png` })

  await panel.getByRole("button", { name: /^Files/ }).click()
  await page.waitForTimeout(700)
  const file = panel.getByText("README.md", { exact: true }).first()
  if (await file.count()) await file.click()
  await page.waitForTimeout(900)
  await page.screenshot({ path: `${OUT}/21-side-files.png` })

  await panel.getByRole("button", { name: "Open in independent tab", exact: true }).click()
  await page.waitForTimeout(1000)
  await page.screenshot({ path: `${OUT}/22-overlay-files.png` })

  await page.getByRole("button", { name: "Back to conversation", exact: true }).click()
  await page.waitForTimeout(900)
  await page.screenshot({ path: `${OUT}/23-overlay-chooser.png` })

  const video = page.video()
  await page.close()
  await video?.saveAs(`${OUT}/demo-side-card.webm`)
})
