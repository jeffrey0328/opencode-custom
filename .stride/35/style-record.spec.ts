import { expect, test } from "@playwright/test"
import { mkdirSync } from "node:fs"
import { seed } from "../utils/app"
import { fixture, mockStressTimeline } from "../utils/session-fixture"
import { mockWorkspace } from "../utils/workspace"

test.use({ serviceWorkers: "block", video: "on" })
test.describe.configure({ mode: "serial" })

const OUT = "../../.stride/35/round3"
mkdirSync(OUT, { recursive: true })

test("demo chat shell", async ({ page }) => {
  await page.setViewportSize({ width: 1286, height: 852 })
  await mockStressTimeline(page)
  await seed(page, { usedProjects: { local: [fixture.project.id] } })
  await page.goto(`/e2e/utils/windows-menu.html?server=${encodeURIComponent(fixture.serverKey)}`)
  await expect(page.getByRole("main")).toBeVisible()
  await page.waitForTimeout(1200)
  await page.screenshot({ path: `${OUT}/01-home.png` })
  await page.getByRole("button", { name: /Example Game/ }).first().click()
  await expect(page.locator('[data-component="composer-editor"]')).toBeVisible({ timeout: 20000 })
  await page.waitForTimeout(1200)
  await page.screenshot({ path: `${OUT}/02-chat.png` })

  await page.locator(".conversation-row").first().hover()
  await page.waitForTimeout(600)
  await page.getByRole("button", { name: "Extensions", exact: true }).click()
  await page.waitForTimeout(900)
  await page.screenshot({ path: `${OUT}/03-extensions.png` })
  await page.keyboard.press("Escape")
  await page.waitForTimeout(400)

  const editor = page.locator('[data-component="composer-editor"]')
  await editor.click()
  await editor.fill("Make the composer match the fourth draft")
  await page.waitForTimeout(900)
  await page.screenshot({ path: `${OUT}/04-compose-typing.png` })
  await editor.fill("")
  await page.waitForTimeout(300)

  await page.locator('[data-action="composer-model"]').click()
  await page.waitForTimeout(1000)
  await page.screenshot({ path: `${OUT}/05-picker.png` })
  await page.keyboard.press("Escape")
  await page.waitForTimeout(400)

  await page.keyboard.press("Control+,")
  await expect(page.getByTestId("settings-screen")).toBeVisible()
  await page.waitForTimeout(900)
  await page.screenshot({ path: `${OUT}/06-settings.png` })
  await page.getByRole("tab", { name: "Appearance", exact: true }).click()
  await page.waitForTimeout(1000)
  await page.screenshot({ path: `${OUT}/07-settings-appearance.png` })
  await page.getByRole("button", { name: "Close", exact: true }).click()
  await page.waitForTimeout(800)
  await page.locator(".conversation-row").first().hover()
  await page.waitForTimeout(900)
  await page.screenshot({ path: `${OUT}/08-chat-active-row.png` })

  const video = page.video()
  await page.close()
  await video?.saveAs(`${OUT}/demo-chat-shell.webm`)
})

test("demo request cards", async ({ page }) => {
  await page.setViewportSize({ width: 1286, height: 852 })
  const sessionID = "ses_request_docks"
  await mockWorkspace(page, {
    name: "RequestDocks",
    directory: "C:/OpenCode/RequestDocks",
    sessions: [{ id: sessionID, title: "Request dock regression" }],
    forms: [
      {
        id: "frm_demo_question",
        sessionID,
        title: "Questions",
        metadata: { kind: "question" },
        fields: [
          {
            key: "q0",
            type: "multiselect",
            title: "Include",
            description: "Which supporting surfaces should remain visible?",
            options: [
              { value: "files", label: "Changed files" },
              { value: "terminal", label: "Terminal" },
            ],
            custom: true,
          },
        ],
      },
    ],
    sessionPermissions: {
      [sessionID]: [
        { id: "perm_demo", sessionID, action: "shell", resources: ["git status"], metadata: {}, save: [] },
      ],
    },
  })
  await page.goto(`/e2e/utils/windows-menu.html?server=${encodeURIComponent(fixture.serverKey)}`)
  await page.waitForTimeout(1000)
  await page.getByRole("button", { name: "Request dock regression", exact: true }).click()
  await expect(page.locator('[data-component="dock-prompt"][data-kind="question"]')).toBeVisible({ timeout: 20000 })
  await page.waitForTimeout(1000)
  await page.screenshot({ path: `${OUT}/09-question.png` })
  await page.getByRole("option", { name: "Changed files", exact: true }).click()
  await page.getByRole("textbox", { name: "Type your own answer…", exact: true }).fill("A short answer")
  await page.waitForTimeout(900)
  await page.screenshot({ path: `${OUT}/10-question-answered.png` })
  const permission = page.locator('[data-component="dock-prompt"][data-kind="permission"]')
  await permission.getByRole("radio", { name: "Allow once", exact: true }).click()
  await page.waitForTimeout(900)
  await page.screenshot({ path: `${OUT}/11-permission.png` })
  const video = page.video()
  await page.close()
  await video?.saveAs(`${OUT}/demo-request-cards.webm`)
})
