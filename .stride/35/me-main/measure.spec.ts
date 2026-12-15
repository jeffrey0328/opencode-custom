import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { expect, test, type Page } from "@playwright/test"
import { SERVER, seed } from "../utils/app"
import { fixture, mockStressTimeline } from "../utils/session-fixture"
import { toggleReview } from "../utils/side-panel"
import { mockWorkspace } from "../utils/workspace"

test.use({ serviceWorkers: "block" })
test.describe.configure({ mode: "serial" })

const OUT = "../../.stride/35/me-main"
const PROTO = JSON.parse(readFileSync("../../.stride/35/proto-styles.json", "utf8")) as Record<string, Record<string, unknown>>
const keysFor = (state: string) => Object.entries(PROTO[state] ?? {}).filter(([, v]) => v).map(([k]) => k)
const PROPS = [
  "color", "background-color", "border-color", "border-radius", "border-width", "font-size", "font-weight",
  "line-height", "letter-spacing", "font-family", "padding-top", "padding-right", "padding-bottom", "padding-left",
  "margin-top", "margin-right", "margin-bottom", "margin-left", "gap", "width", "height", "min-height",
  "box-shadow", "opacity", "display", "align-items", "justify-content", "flex-direction",
]

const SIDEBAR = {
  aside: "[data-slot=vertical-tabs-mount]", search: ".conversation-search", searchInput: ".conversation-search input",
  searchKbd: ".conversation-search kbd", launch: ".conversation-action", launch2: ".conversation-action",
  launchIcon: ".conversation-action svg", grouphead: ".conversation-heading", project: ".conversation-project",
  projectFolder: ".conversation-project svg",
  projectName: ".conversation-project .truncate, .conversation-project [data-slot=project-name]",
  row: ".conversation-row", rowTime: ".conversation-row time", footMore: ".conversation-footer > button:first-child",
  win: null, winSvg: null,
}
const HOME = {
  ...SIDEBAR, titlebar: "h1.conversation-caption", caption: ".conversation-caption-line",
  captionTopic: ".conversation-topic", welcome: ".desktop-draft", brand: ".brand-lockup",
  brandIcon: ".brand-lockup > svg", brandText: ".brand-lockup b", brandSmall: ".brand-lockup b span",
  tag: "[data-slot=desktop-draft-location]", projectChoice: "[data-action=prompt-project]",
  compose: '[data-component="composer"]', composeEditor: '[data-component="composer-editor"]',
  sendrow: '[data-slot="composer-toolbar"]', sendrowLine: '[data-slot="composer-controls"]',
  composeIcon: '[data-action="composer-attach"]', composeModel: '[data-action="composer-model"]',
  send: '[data-action="composer-submit"]', recent: ".desktop-recent", recentTitle: ".desktop-recent h2",
  recentRow: ".desktop-recent button", recentIcon: ".desktop-recent button > svg",
  recentName: ".desktop-recent button bdi:first-of-type", recentProject: ".desktop-recent button bdi:nth-of-type(2)",
  recentTime: ".desktop-recent time",
}
const CHAT = {
  ...SIDEBAR, titlebar: '[data-slot="session-titlebar"]', caption: ".session-titlebar .session-header-layout",
  captionCrumb: '[data-slot="session-location-trigger"]', captionSlash: ".session-header-separator",
  captionTopic: ".session-titlebar h1", compose: '[data-component="composer"]',
  composeEditor: '[data-component="composer-editor"]', sendrow: '[data-slot="composer-toolbar"]',
  sendrowLine: '[data-slot="composer-controls"]', composeIcon: '[data-action="composer-attach"]',
  composeModel: '[data-action="composer-model"]', send: '[data-action="composer-submit"]',
  chat: '[data-slot="session-turn-message-content"]', bubble: '[data-slot="user-message-text"]',
  answer: '[data-component="text-part"]', rowActive: ".conversation-row[aria-current=page]",
}
const SIDE = {
  ...HOME, side: "#review-panel", panehead: ".session-review-v2-tabs-bar", paneheadButton: "[data-slot=tabs-trigger]",
  sheet: "[data-slot=tabs-trigger-wrapper]", sheetActive: "[data-slot=tabs-trigger-wrapper]:has([data-selected])",
  sheetTabBar: ".session-review-v2-tabs-bar", chooser: ".workspace-chooser",
  chooserButton: '.workspace-toolbar button[aria-label="Open in independent tab"]',
  chooserIcon: '.workspace-toolbar button[aria-label="Open in independent tab"]',
  splitterRight: '[role=separator][aria-label="Resize workspace"]', sideToolHead: ".workspace-toolbar",
}
const SIDE_FILES = { ...SIDE, chooser: null, chooserButton: null, chooserIcon: null, tree: "[data-slot=session-review-v2-sidebar]", document: "[data-slot=session-review-v2-preview]" }
const OVERLAY = {
  ...SIDEBAR, titlebar: ".session-titlebar", caption: ".session-titlebar .session-header-layout",
  captionTopic: ".session-titlebar h1", overlay: "[data-slot=session-side-panel-presence]",
  overlayBody: '[data-slot="tabs-content"]',
  overlayHead: '.workspace-toolbar[data-independent="true"]', overlayBack: ".workspace-back", overlayTopic: ".workspace-topic",
}
const SETTINGS = {
  ...HOME, settingsModal: ".bean-settings-dialog", settingsNav: ".settings-sidebar",
  setting: '.settings-nav-groups [data-slot="tabs-v2-trigger"]',
  settingActive: '.settings-nav-groups [data-slot="tabs-v2-trigger"][data-selected]', settingsScroll: ".settings-panel",
  settingsH2: ".bean-settings-header h2", field: '[data-component="settings-row"]',
  switch: '[data-component="switch"] [data-slot="switch-control"]', picker: '[data-component="select-v2"]',
}
const PICKER = {
  ...HOME, modelPicker: '[data-component="dialog-v2"] [data-slot="dialog-container"]',
  modelSearch: '.model-dialog [data-slot="search-list-search"]',
  providerRow: '.model-dialog [data-model-picker-view="providers"] [data-slot="search-list-row"]',
  addProvider: '.model-dialog [data-slot="model-dialog-connect"]',
}
const QUESTION = {
  ...CHAT, requestCard: '[data-component="dock-prompt"][data-kind="question"]', requestCardH3: '[data-slot="question-text"]',
  requestOption: '[data-slot="windows-question-option"]', ownAnswerInput: '[data-slot="windows-question-custom"]',
  requestFootDark: '[data-slot="windows-question-advance"]', requestHeadIco: '[data-slot="question-header-top"] button',
}
const PERMISSION = {
  ...CHAT, requestCard: '[data-component="dock-prompt"][data-kind="permission"]',
  requestCardH3: '[data-slot="permission-new-title"]', requestOption: '[data-slot="permission-new-choice"]',
  requestFootDark: '[data-slot="permission-footer"] button', requestHeadIco: '[data-slot="permission-new-header"] button',
}
const NOTES: Record<string, string> = { win: "原生 Windows 窗口控件", winSvg: "原生 Windows 窗口控件图标" }
const INDEX: Record<string, Record<string, number>> = {
  home: { launch2: 1 }, chat: { launch2: 1 }, "side-chooser": { launch2: 1 }, "side-files": { launch2: 1 },
  overlay: { launch2: 1 }, settings: { launch2: 1 }, picker: { launch2: 1 }, question: { launch2: 1 }, permission: { launch2: 1 },
}

async function measure(page: Page, state: string, map: Record<string, string | null>) {
  const keys = keysFor(state)
  const values = await page.evaluate(({ map, keys, props, indices }) => {
    const out: Record<string, unknown> = {}
    for (const key of keys) {
      const selector = map[key]
      const el = selector ? document.querySelectorAll(selector)[indices[key] ?? 0] : undefined
      if (!el) { out[key] = null; continue }
      const cs = getComputedStyle(el)
      const r = el.getBoundingClientRect()
      const value: Record<string, unknown> = { rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)] }
      for (const prop of props) value[prop] = cs.getPropertyValue(prop)
      out[key] = value
    }
    return out
  }, { map, keys, props: PROPS, indices: INDEX[state] ?? {} })
  const mapping: Record<string, string | null> = {}
  for (const key of keys) mapping[key] = map[key as keyof typeof map] ?? NOTES[key] ?? null
  mkdirSync(OUT, { recursive: true })
  writeFileSync(`${OUT}/state-${state}.json`, JSON.stringify(values, null, 1))
  writeFileSync(`${OUT}/map-${state}.json`, JSON.stringify(mapping, null, 1))
  console.log(state, "missing", keys.filter((key) => values[key] === null))
}

const files = {
  fileList: () => [
    { name: "README.md", path: "README.md", absolute: `${fixture.directory}/README.md`, type: "file", ignored: false },
    { name: "src", path: "src", absolute: `${fixture.directory}/src`, type: "directory", ignored: false },
    { name: "src/app.ts", path: "src/app.ts", absolute: `${fixture.directory}/src/app.ts`, type: "file", ignored: false },
    { name: "src/notes.md", path: "src/notes.md", absolute: `${fixture.directory}/src/notes.md`, type: "file", ignored: false },
  ],
  fileContent: () => ({ type: "text", content: "# Panel\n\nA short document used by the style probe." }),
}

async function openHome(page: Page, withFiles = false) {
  await mockStressTimeline(page, withFiles ? files : {})
  await seed(page, { usedProjects: { local: [fixture.project.id] } })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: fixture.serverKey })}`)
  await expect(page.locator('[data-component="new-session"]')).toBeVisible()
  await page.waitForTimeout(400)
}

async function openChat(page: Page) {
  await mockStressTimeline(page)
  await seed(page, { usedProjects: { local: [fixture.project.id] } })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: fixture.serverKey })}`)
  await page.getByRole("button", { name: /Example Game/ }).first().click()
  await expect(page.locator('[data-component="composer-editor"]')).toBeVisible({ timeout: 20000 })
  await page.waitForTimeout(400)
}

const shot = (page: Page, state: string) => page.screenshot({ path: `${OUT}/prod-${state}.png` })

test("home", async ({ page }) => {
  await page.setViewportSize({ width: 1286, height: 852 })
  await openHome(page)
  await shot(page, "home")
  await measure(page, "home", HOME)
})

test("chat", async ({ page }) => {
  await page.setViewportSize({ width: 1286, height: 852 })
  await openChat(page)
  await shot(page, "chat")
  await measure(page, "chat", CHAT)
})

test("side-chooser", async ({ page }) => {
  await page.setViewportSize({ width: 1286, height: 852 })
  await openHome(page)
  await toggleReview(page)
  await expect(page.locator("#review-panel")).toBeVisible()
  await page.waitForTimeout(500)
  await shot(page, "side-chooser")
  await measure(page, "side-chooser", SIDE)
})

test("side-files", async ({ page }) => {
  await page.setViewportSize({ width: 1286, height: 852 })
  await openHome(page, true)
  await toggleReview(page)
  const panel = page.locator("#review-panel")
  await expect(panel).toBeVisible()
  await panel.getByRole("button", { name: /^Files/ }).click()
  await page.waitForTimeout(500)
  const file = panel.getByText("README.md", { exact: true }).first()
  if (await file.count()) await file.click()
  await page.waitForTimeout(500)
  await shot(page, "side-files")
  await measure(page, "side-files", SIDE_FILES)
})

test("overlay", async ({ page }) => {
  await page.setViewportSize({ width: 1286, height: 852 })
  await openHome(page, true)
  await toggleReview(page)
  const panel = page.locator("#review-panel")
  await expect(panel).toBeVisible()
  await panel.getByRole("button", { name: /^Files/ }).click()
  await page.waitForTimeout(400)
  const file = panel.getByText("README.md", { exact: true }).first()
  if (await file.count()) await file.click()
  await page.waitForTimeout(300)
  await panel.getByRole("button", { name: "Open in independent tab", exact: true }).click()
  await page.waitForTimeout(600)
  await shot(page, "overlay")
  await measure(page, "overlay", OVERLAY)
})

test("settings", async ({ page }) => {
  await page.setViewportSize({ width: 1286, height: 852 })
  await openHome(page)
  await page.keyboard.press("Control+,")
  await expect(page.getByTestId("settings-screen")).toBeVisible()
  await page.waitForTimeout(400)
  await shot(page, "settings")
  await measure(page, "settings", SETTINGS)
})

test("picker", async ({ page }) => {
  await page.setViewportSize({ width: 1286, height: 852 })
  await openHome(page)
  await page.locator('[data-action="composer-model"]').click()
  await expect(page.locator('[data-component="dialog-v2"]').last()).toBeVisible()
  await page.waitForTimeout(300)
  await shot(page, "picker")
  await measure(page, "picker", PICKER)
})

const requestSession = {
  name: "RequestDocks", directory: "C:/OpenCode/RequestDocks",
  sessions: [{ id: "ses_request_docks", title: "Request dock regression" }],
  pageMessages: () => ({ items: [
    { id: "msg_dock_user", type: "user", text: "Show me the docked request.", time: { created: 1 } },
    { id: "msg_dock_assistant", type: "assistant", agent: "build", model: { id: "test", providerID: "opencode" }, content: [{ type: "text", text: "Here is the docked request." }], time: { created: 2, completed: 3 } },
  ] }),
}

test("question", async ({ page }) => {
  await page.setViewportSize({ width: 1286, height: 852 })
  await mockWorkspace(page, { ...requestSession, forms: [{ id: "frm_style_question", sessionID: "ses_request_docks", title: "Questions", metadata: { kind: "question" }, fields: [{ key: "q0", type: "multiselect", title: "Include", description: "Which supporting surfaces should remain visible?", options: [{ value: "files", label: "Changed files" }, { value: "terminal", label: "Terminal" }], custom: true }] }] })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await page.getByRole("button", { name: "Request dock regression", exact: true }).click()
  await expect(page.locator('[data-component="dock-prompt"][data-kind="question"]')).toBeVisible({ timeout: 20000 })
  await page.waitForTimeout(300)
  await shot(page, "question")
  await measure(page, "question", QUESTION)
})

test("permission", async ({ page }) => {
  await page.setViewportSize({ width: 1286, height: 852 })
  await mockWorkspace(page, { ...requestSession, sessionPermissions: { ses_request_docks: [{ id: "perm_style", sessionID: "ses_request_docks", action: "shell", resources: ["git status"], metadata: {}, save: [] }] } })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await page.getByRole("button", { name: "Request dock regression", exact: true }).click()
  await expect(page.locator('[data-component="dock-prompt"][data-kind="permission"]')).toBeVisible({ timeout: 20000 })
  await page.waitForTimeout(300)
  await shot(page, "permission")
  await measure(page, "permission", PERMISSION)
})
