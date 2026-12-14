import { mkdirSync, writeFileSync } from "node:fs"
import { expect, test, type Page } from "@playwright/test"
import { seed } from "../utils/app"
import { fixture, mockStressTimeline } from "../utils/session-fixture"
import { mockWorkspace, openDraft } from "../utils/workspace"

test.use({ serviceWorkers: "block" })
test.describe.configure({ mode: "serial" })

const OUT = "../../.stride/35/measured"
const PROPS = [
  "color",
  "background-color",
  "border-top-color",
  "border-right-color",
  "border-bottom-color",
  "border-left-color",
  "border-top-width",
  "border-right-width",
  "border-bottom-width",
  "border-left-width",
  "border-radius",
  "font-size",
  "font-weight",
  "line-height",
  "letter-spacing",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "gap",
  "width",
  "height",
  "min-height",
  "box-shadow",
  "opacity",
  "display",
  "align-items",
  "justify-content",
  "flex-direction",
]

const SIDEBAR = {
  aside: ["[data-slot=vertical-tabs-mount]"],
  search: [".conversation-search"],
  searchInput: [".conversation-search input"],
  searchKbd: [".conversation-search kbd"],
  launch: [".conversation-action", 0],
  launch2: [".conversation-action", 1],
  launchIcon: [".conversation-action svg"],
  grouphead: [".conversation-heading"],
  project: [".conversation-project"],
  projectFolder: [".conversation-project svg"],
  projectName: [".conversation-project .truncate, .conversation-project [data-slot=project-name]"],
  row: [".conversation-row"],
  rowTime: [".conversation-row time"],
  footMore: [".conversation-footer > button:first-child"],
  rowActive: [".conversation-row[aria-current=page]"],
}

const HOME = {
  ...SIDEBAR,
  caption: [".conversation-caption"],
  welcome: [".desktop-draft"],
  brand: [".brand-lockup"],
  brandIcon: [".brand-lockup svg"],
  brandText: [".brand-lockup b"],
  brandSmall: [".brand-lockup b span"],
  tag: ["[data-slot=desktop-draft-location]"],
  projectChoice: ["[data-action=prompt-project]"],
  compose: ['[data-component="composer"]'],
  composeEditor: ['[data-component="composer-editor"]'],
  sendrow: ['[data-slot="composer-toolbar"]'],
  composeIcon: ['[data-action="composer-attach"]'],
  composeModel: ['[data-action="composer-model"]'],
  send: ['[data-action="composer-submit"]'],
  recent: [".desktop-recent"],
  recentTitle: [".desktop-recent h2"],
  recentRow: [".desktop-recent button"],
  recentIcon: [".desktop-recent button svg"],
  recentName: [".desktop-recent button bdi:first-of-type"],
  recentProject: [".desktop-recent button bdi:nth-of-type(2)"],
  recentTime: [".desktop-recent time"],
}

const CHAT = {
  ...SIDEBAR,
  titlebar: [".session-header-layout"],
  caption: [".session-header-location"],
  captionCrumb: ["[data-slot=session-location-trigger]"],
  captionTopic: [".session-header-title h1"],
  chat: ['[data-slot="session-timeline-visible"]'],
  bubble: ['[data-slot="user-message-text"]'],
  compose: ['[data-component="composer"]'],
  composeEditor: ['[data-component="composer-editor"]'],
  sendrow: ['[data-slot="composer-toolbar"]'],
  composeIcon: ['[data-action="composer-attach"]'],
  composeModel: ['[data-action="composer-model"]'],
  send: ['[data-action="composer-submit"]'],
}

const SETTINGS = {
  settingsModal: [".bean-settings-dialog"],
  settingsNav: [".settings-sidebar"],
  setting: ['.settings-nav-groups [data-slot="tabs-v2-trigger"]'],
  settingActive: ['.settings-nav-groups [data-slot="tabs-v2-trigger"][data-selected]'],
  settingsScroll: [".settings-panel"],
  settingsH2: [".bean-settings-header h2"],
  field: ['[data-component="settings-row"]'],
  switch: ['[data-component="switch"] [data-slot="switch-control"]'],
  picker: ['[data-component="select-v2"]'],
}

const PICKER = {
  modelPicker: ['[data-component="dialog-v2"] [data-slot="dialog-container"]'],
  modelSearch: ['[data-component="dialog-v2"] [data-slot="dialog-container"] input'],
  providerRow: ['[data-component="dialog-v2"] [data-slot="dialog-container"] [role="option"]'],
  addProvider: ['[data-component="dialog-v2"] [data-slot="dialog-container"] [data-variant="contrast"]'],
}

const QUESTION = {
  requestCard: ['[data-component="dock-prompt"][data-kind="question"]'],
  requestCardH3: ['[data-slot="question-text"]'],
  requestOption: ['[data-slot="windows-question-option"]'],
  ownAnswerInput: ['[data-slot="windows-question-custom"]'],
  requestFootDark: ['[data-slot="windows-question-advance"]'],
  requestHeadIco: ['[data-slot="question-header-top"] button'],
}

const PERMISSION = {
  requestCard: ['[data-component="dock-prompt"][data-kind="permission"]'],
  requestCardH3: ['[data-slot="permission-new-title"]'],
  requestOption: ['[data-slot="permission-new-choice"]'],
  requestFootDark: ['[data-slot="permission-footer"] button'],
  requestHeadIco: ['[data-slot="permission-new-header"] button'],
}

const requestSession = {
  name: "RequestDocks",
  directory: "C:/OpenCode/RequestDocks",
  sessions: [{ id: "ses_request_docks", title: "Request dock regression" }],
}

async function measure(page: Page, state: string, keys: Record<string, (string | number)[]>, root?: string) {
  const result = await page.evaluate(
    ({ keys, props, root }) => {
      const scopes = root ? [...document.querySelectorAll(root)] : [document.documentElement]
      const base = (scopes.at(-1) ?? document.documentElement).getBoundingClientRect()
      const out: Record<string, unknown> = {}
      for (const [key, spec] of Object.entries(keys)) {
        const [selector, index] = spec as [string, number | undefined]
        let el: Element | undefined
        if (root) {
          for (const scope of scopes) {
            const all = scope.querySelectorAll(selector)
            if (all[index ?? 0]) el = all[index ?? 0]
          }
        } else {
          el = document.querySelectorAll(selector)[index ?? 0] ?? undefined
        }
        if (!el) {
          out[key] = null
          continue
        }
        const cs = getComputedStyle(el)
        const r = el.getBoundingClientRect()
        const values: Record<string, string> = {}
        for (const prop of props) values[prop] = cs.getPropertyValue(prop)
        out[key] = {
          rect: [Math.round(r.x - base.x), Math.round(r.y - base.y), Math.round(r.width), Math.round(r.height)],
          ...values,
        }
      }
      return out
    },
    { keys, props: PROPS, root },
  )
  mkdirSync(OUT, { recursive: true })
  writeFileSync(`${OUT}/${state}.json`, JSON.stringify(result, null, 1))
  return Object.entries(result)
    .filter(([, value]) => !value)
    .map(([key]) => key)
}

async function openHome(page: Page) {
  await mockStressTimeline(page)
  await seed(page, { usedProjects: { local: [fixture.project.id] } })
  await page.goto(`/e2e/utils/windows-menu.html?server=${encodeURIComponent(fixture.serverKey)}`)
  await expect(page.getByRole("main")).toBeVisible()
}

test("home", async ({ page }) => {
  await page.setViewportSize({ width: 1286, height: 852 })
  await openHome(page)
  await expect(page.locator('[data-component="composer-editor"]')).toBeVisible()
  await page.waitForTimeout(600)
  await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined))
  console.log("home missing", await measure(page, "home", HOME))
  await page.screenshot({ path: "../../.stride/35/measured/home.png" })
})

test("chat", async ({ page }) => {
  await page.setViewportSize({ width: 1286, height: 852 })
  await mockStressTimeline(page)
  await seed(page, { usedProjects: { local: [fixture.project.id] } })
  await page.goto(`/e2e/utils/windows-menu.html?server=${encodeURIComponent(fixture.serverKey)}`)
  await expect(page.getByRole("main")).toBeVisible()
  await page.getByRole("button", { name: /Example Game/ }).first().click()
  await expect(page.locator('[data-component="composer-editor"]')).toBeVisible({ timeout: 20000 })
  await page.waitForTimeout(600)
  await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined))
  console.log("chat missing", await measure(page, "chat", CHAT))
  await page.screenshot({ path: "../../.stride/35/measured/chat.png" })
})

test("settings", async ({ page }) => {
  await page.setViewportSize({ width: 1286, height: 852 })
  await mockStressTimeline(page)
  await seed(page, { usedProjects: { local: [fixture.project.id] } })
  await page.goto(`/e2e/utils/windows-menu.html?server=${encodeURIComponent(fixture.serverKey)}`)
  await expect(page.getByRole("main")).toBeVisible()
  await page.getByRole("button", { name: /Example Game/ }).first().click()
  await expect(page.locator('[data-component="composer-editor"]')).toBeVisible({ timeout: 20000 })
  await page.keyboard.press("Control+,")
  await expect(page.getByTestId("settings-screen")).toBeVisible()
  await page.waitForTimeout(600)
  console.log("settings missing", await measure(page, "settings", SETTINGS))
  await page.screenshot({ path: "../../.stride/35/measured/settings.png" })
})

test("question", async ({ page }) => {
  await page.setViewportSize({ width: 1286, height: 852 })
  await mockWorkspace(page, {
    ...requestSession,
    forms: [
      {
        id: "frm_style_question",
        sessionID: "ses_request_docks",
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
  })
  await page.goto(`/e2e/utils/windows-menu.html?server=${encodeURIComponent(fixture.serverKey)}`)
  await page.getByRole("button", { name: "Request dock regression", exact: true }).click()
  await expect(page.locator('[data-component="dock-prompt"][data-kind="question"]')).toBeVisible({ timeout: 20000 })
  await page.waitForTimeout(400)
  console.log("question missing", await measure(page, "question", QUESTION))
  await page.screenshot({ path: "../../.stride/35/measured/question.png" })
})

test("permission", async ({ page }) => {
  await page.setViewportSize({ width: 1286, height: 852 })
  await mockWorkspace(page, {
    ...requestSession,
    sessionPermissions: {
      ses_request_docks: [
        {
          id: "perm_style",
          sessionID: "ses_request_docks",
          action: "shell",
          resources: ["git status"],
          metadata: {},
          save: [],
        },
      ],
    },
  })
  await page.goto(`/e2e/utils/windows-menu.html?server=${encodeURIComponent(fixture.serverKey)}`)
  await page.getByRole("button", { name: "Request dock regression", exact: true }).click()
  await expect(page.locator('[data-component="dock-prompt"][data-kind="permission"]')).toBeVisible({ timeout: 20000 })
  await page.waitForTimeout(400)
  console.log("permission missing", await measure(page, "permission", PERMISSION))
  await page.screenshot({ path: "../../.stride/35/measured/permission.png" })
})

test("picker", async ({ page }) => {
  await page.setViewportSize({ width: 1286, height: 852 })
  await mockWorkspace(page, { name: "Bean" })
  await openDraft(page, { name: "Bean" })
  await page.locator('[data-action="composer-model"]').click()
  await expect(page.locator('[data-component="dialog-v2"]').last()).toBeVisible()
  await page.waitForTimeout(400)
  console.log("picker missing", await measure(page, "picker", PICKER, '[data-component="dialog-v2"]'))
  await page.screenshot({ path: "../../.stride/35/measured/picker.png" })
})
