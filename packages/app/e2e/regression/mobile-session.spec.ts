import { expect, test } from "@playwright/test"
import { sessionHref } from "../utils/app"
import { browseFiles, openFileLauncher, toggleReview } from "../utils/side-panel"
import { fixture, mockStressTimeline } from "../utils/session-fixture"
import { fileNode, mockWorkspace } from "../utils/workspace"
import { APP_READY_TIMEOUT } from "../utils/waits"

async function openStress(page: Parameters<typeof mockStressTimeline>[0], extra: Parameters<typeof mockStressTimeline>[1] = {}) {
  await mockStressTimeline(page, extra)
}

test("the project menu's changes row switches the view and keeps the side tabs", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await openStress(page, {
    fileList: (path) => (path ? [] : [fileNode(fixture.directory, "README.md")]),
    fileContent: (path) => ({ type: "text", content: `contents:${path}` }),
  })
  await page.goto(sessionHref(fixture.targetID))

  // One click previews the file in place of the Open file tab.
  const panel = page.locator("#review-panel")
  const readme = panel.getByRole("tab", { name: "README.md", exact: true })
  await toggleReview(page)
  await openFileLauncher(panel)
  await panel.getByRole("treeitem", { name: "README.md", exact: true }).click()
  await expect(readme).toHaveAttribute("aria-selected", "true")
  await expect(panel.getByRole("tab", { name: "Open file", exact: true })).toHaveCount(0)

  // After a reload forgets the preview, a stored Open file tab is still the slot a file open replaces.
  const launcher = panel.getByRole("tab", { name: "Open file", exact: true })
  await browseFiles(page)
  await expect(launcher).toHaveAttribute("aria-selected", "true")
  // The launcher opens beside the preview; closing the file leaves only the launcher stored.
  await readme.click({ button: "middle" })
  await expect(readme).toHaveCount(0)
  await expect(launcher).toHaveAttribute("aria-selected", "true")
  await page.reload()
  await expect(launcher).toHaveAttribute("aria-selected", "true")
})

test("a palette pick opens the file in the side region", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await openStress(page, {
    fileList: (path) => (path ? [] : [fileNode(fixture.directory, "README.md")]),
    fileContent: (path) => ({ type: "text", content: `contents:${path}` }),
    findFiles: ({ query }) => ("README.md".includes(query) ? [fileNode(fixture.directory, "README.md")] : []),
  })
  await page.goto(sessionHref(fixture.targetID))
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable({ timeout: APP_READY_TIMEOUT })

  await page.keyboard.press("ControlOrMeta+p")
  const dialog = page.getByRole("dialog")
  await dialog.getByRole("combobox").fill("README")
  await dialog.getByRole("option", { name: "/ README.md", exact: true }).click()
  await expect(dialog).toHaveCount(0)

  const panel = page.locator("#review-panel")
  await expect(panel.getByRole("tab", { name: "README.md", exact: true })).toHaveAttribute("aria-selected", "true")
  await expect(panel.getByText("contents:README.md", { exact: true })).toBeVisible()
})

test.describe("phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test("the list opens a conversation and the header returns to the list", async ({ page }) => {
    await mockWorkspace(page, {
      name: "Phone shell",
      sessions: [
        { id: "ses_phone_a", title: "Rewrite the phone list" },
        { id: "ses_phone_b", title: "Review the pull request" },
      ],
      seed: { tabs: [] },
    })
    await page.goto("/")

    const header = page.locator('[data-slot="mobile-header"]')
    await expect(header).toHaveAttribute("data-kind", "list")
    await expect(page.getByRole("button", { name: "Choose a device", exact: true })).toBeVisible()
    await expect(page.getByRole("button", { name: "Cloud devices (not available yet)", exact: true })).toBeDisabled()
    await expect(page.getByRole("button", { name: "Settings", exact: true })).toBeVisible()

    const rows = page.locator('[data-component="home-session-row"]')
    await expect(rows).toHaveCount(2)
    await rows.filter({ hasText: "Rewrite the phone list" }).click()
    await expect(page).toHaveURL(sessionHref("ses_phone_a"))
    await expect(header).toHaveAttribute("data-kind", "conversation")
    await expect(page.locator('[data-slot="mobile-tab-title"]')).toHaveText("Rewrite the phone list")
    await expect(page.locator('[data-slot="mobile-tab-subtitle"]')).toContainText("Phone shell")
    // A phone keeps no tab for the conversation it shows.
    await expect(page.locator("[data-titlebar-tab]")).toHaveCount(0)

    await page.getByRole("button", { name: "Back to conversations", exact: true }).click()
    await expect(page).toHaveURL("/")
    await expect(header).toHaveAttribute("data-kind", "list")
    await expect(rows).toHaveCount(2)
  })

  test("the header steps back from a subagent to its parent conversation, then to the list", async ({ page }) => {
    await mockWorkspace(page, {
      name: "Phone subagent",
      sessions: [
        { id: "ses_phone_parent", title: "Plan the release" },
        { id: "ses_phone_child", title: "Explore the changelog", parentID: "ses_phone_parent" },
      ],
      seed: { tabs: [] },
    })
    await page.goto(sessionHref("ses_phone_child"))

    const header = page.locator('[data-slot="mobile-header"]')
    await expect(header).toHaveAttribute("data-kind", "conversation")
    await expect(page.locator('[data-slot="mobile-tab-title"]')).toHaveText("Explore the changelog")

    await page.getByRole("button", { name: "Back to parent conversation", exact: true }).click()
    await expect(page).toHaveURL(sessionHref("ses_phone_parent"))
    await expect(page.locator('[data-slot="mobile-tab-title"]')).toHaveText("Plan the release")

    await page.getByRole("button", { name: "Back to conversations", exact: true }).click()
    await expect(page).toHaveURL("/")
    await expect(header).toHaveAttribute("data-kind", "list")
  })

  test("the conversation's web pages list its links, and remember the ones opened from this phone", async ({ page }) => {
    await mockWorkspace(page, {
      name: "Phone web",
      sessions: [{ id: "ses_phone_web", title: "Find the docs" }],
      pageMessages: () => ({
        items: [
          { id: "msg_web_user", type: "user", text: "Where is the guide?", time: { created: 1 } },
          {
            id: "msg_web_reply",
            type: "assistant",
            agent: "build",
            model: { id: "test", providerID: "opencode" },
            content: [
              {
                type: "text",
                text: "Guide: https://docs.example.com/guide and the dev server is http://localhost:3000",
              },
            ],
            time: { created: 2, completed: 3 },
          },
        ],
      }),
      seed: { tabs: [] },
    })
    await page.goto(sessionHref("ses_phone_web"))
    await expect(page.locator('[data-slot="mobile-header"]')).toHaveAttribute("data-kind", "conversation")

    const panel = page.locator('[data-slot="phone-web-panel"]')
    const guide = panel.getByRole("button", { name: "https://docs.example.com/guide", exact: true })
    await page.getByRole("button", { name: "Web pages", exact: true }).click()
    await expect(guide).toHaveCount(1)
    await expect(panel.getByRole("button", { name: "http://localhost:3000", exact: true })).toHaveCount(0)
    await expect(panel.locator('[data-local]')).toContainText("http://localhost:3000")

    const popup = page.waitForEvent("popup")
    await guide.click()
    await popup

    await page.reload()
    await expect(page.locator('[data-slot="mobile-header"]')).toHaveAttribute("data-kind", "conversation")
    await page.getByRole("button", { name: "Web pages", exact: true }).click()
    await expect(guide).toHaveCount(2)

    await page.goto("/")
    await expect(page.locator('[data-slot="mobile-header"]')).toHaveAttribute("data-kind", "list")
    await expect(page.getByRole("button", { name: "Web pages", exact: true })).toHaveCount(0)
  })

  test("the web pages panel says when only the loaded messages are listed", async ({ page }) => {
    await mockWorkspace(page, {
      name: "Phone partial",
      sessions: [{ id: "ses_phone_partial", title: "A long conversation" }],
      pageMessages: () => ({
        items: [
          {
            id: "msg_partial_reply",
            type: "assistant",
            agent: "build",
            model: { id: "test", providerID: "opencode" },
            content: [{ type: "text", text: "Read https://docs.example.com/recent" }],
            time: { created: 2, completed: 3 },
          },
        ],
        cursor: "older-page",
      }),
      seed: { tabs: [] },
    })
    await page.goto(sessionHref("ses_phone_partial"))
    await expect(page.locator('[data-slot="mobile-header"]')).toHaveAttribute("data-kind", "conversation")

    await page.getByRole("button", { name: "Web pages", exact: true }).click()
    const panel = page.locator('[data-slot="phone-web-panel"]')
    await expect(panel.getByRole("button", { name: "https://docs.example.com/recent", exact: true })).toHaveCount(1)
    await expect(panel.locator('[data-slot="phone-web-partial"]')).toHaveText(
      "Older messages are not loaded yet, so only the loaded messages are listed.",
    )
  })

  test("the question card hides its number badges on the phone and keeps the keyboard hints", async ({ page }) => {
    await mockWorkspace(page, {
      name: "Phone question",
      sessions: [{ id: "ses_phone_question", title: "Pick a direction" }],
      forms: [
        {
          id: "frm_phone_question",
          sessionID: "ses_phone_question",
          title: "Questions",
          metadata: { kind: "question" },
          fields: [
            {
              key: "q0",
              type: "string",
              title: "Direction",
              options: [
                { value: "minimal", label: "Minimal" },
                { value: "dense", label: "Dense" },
              ],
              custom: true,
            },
          ],
        },
      ],
      seed: { tabs: [] },
    })
    await page.goto(sessionHref("ses_phone_question"))
    await expect(page.locator('[data-slot="mobile-header"]')).toHaveAttribute("data-kind", "conversation")

    const dock = page.locator('[data-component="dock-prompt"][data-kind="question"]')
    const minimal = dock.getByRole("option", { name: /Minimal/ })
    await expect(minimal).toBeVisible()
    await expect(minimal).toHaveAttribute("aria-keyshortcuts", "1")
    await expect(dock.locator('[data-slot="question-option-shortcut"]')).toHaveCount(2)
    await expect(dock.locator('[data-slot="question-option-shortcut"]:visible')).toHaveCount(0)
  })

  test("the device menu lists the device, closes on Escape and returns focus", async ({ page }) => {
    await mockWorkspace(page, { name: "Phone menu", seed: { tabs: [] } })
    await page.goto("/")

    const trigger = page.locator('[data-slot="mobile-device-trigger"]')
    await trigger.click()
    const menu = page.getByRole("menu", { name: "Choose a device", exact: true })
    await expect(menu.getByRole("menuitemradio")).toHaveCount(1)
    await expect(menu.getByRole("menuitemradio")).toBeChecked()

    await page.keyboard.press("Escape")
    await expect(menu).toBeHidden()
    await expect(trigger).toBeFocused()
  })

  test("a request waiting on you shows on its row and on the device", async ({ page }) => {
    await mockWorkspace(page, {
      name: "Phone pending",
      sessions: [
        { id: "ses_waiting", title: "Waiting for approval" },
        { id: "ses_idle", title: "Nothing to do" },
      ],
      sessionPermissions: {
        ses_waiting: [
          {
            id: "permission-1",
            sessionID: "ses_waiting",
            action: "shell",
            resources: ["git status"],
            metadata: {},
            save: [],
          },
        ],
      },
      seed: { tabs: [] },
    })
    await page.goto("/")

    const rows = page.locator('[data-component="home-session-row"]')
    await expect(rows).toHaveCount(2)
    await expect(rows.filter({ hasText: "Waiting for approval" }).locator('[data-slot="mobile-pending-badge"]')).toHaveText("1")
    await expect(rows.filter({ hasText: "Nothing to do" }).locator('[data-slot="mobile-pending-badge"]')).toHaveCount(0)
    await expect(page.locator('[data-slot="mobile-device-trigger"] [data-slot="mobile-pending-badge"]')).toHaveText("1")
  })

  test("settings shows the phone's cards and returns to the conversation it was opened from", async ({ page }) => {
    await mockWorkspace(page, {
      name: "Phone settings",
      sessions: [{ id: "ses_settings", title: "Open settings here" }],
      seed: { tabs: [] },
    })
    await page.goto("/")

    await page.locator('[data-component="home-session-row"]').filter({ hasText: "Open settings here" }).click()
    await expect(page).toHaveURL(sessionHref("ses_settings"))
    await page.getByRole("button", { name: "Settings", exact: true }).click()
    await expect(page).toHaveURL("/settings")

    const settings = page.locator('[data-slot="phone-settings"]')
    await expect(settings).toBeVisible()

    for (const name of ["Devices", "Appearance", "Voice and notifications"])
      await expect(settings.getByText(name, { exact: true })).toBeVisible()

    await page.getByRole("button", { name: "Back to app", exact: true }).click()
    await expect(page).toHaveURL(sessionHref("ses_settings"))
    await expect(page.locator('[data-slot="mobile-header"]')).toHaveAttribute("data-kind", "conversation")
  })
})
