import { expect, test, type Page } from "@playwright/test"
import { REMOTE_SERVER, SERVER, project, provider, session } from "../utils/app"
import { setRemoteNetwork } from "../utils/remote-network"
import { installSseTransport } from "../utils/sse-transport"
import { mockRemoteServer, mockWorkspace } from "../utils/workspace"
import { APP_READY_TIMEOUT } from "../utils/waits"

test("desktop device switching keeps projects, conversations and drafts separate", async ({ page }) => {
  const directory = "C:/OpenCode/shared"
  const local = session({ id: "ses_device_local", directory, projectID: "proj_local", title: "Local conversation" })
  const remote = session({ id: "ses_device_remote", directory, projectID: "proj_remote", title: "Remote conversation" })

  await mockWorkspace(page, {
    name: "shared",
    directory,
    project: { id: "proj_local" },
    sessions: [local],
    seed: { usedProjects: { local: ["proj_local"], [REMOTE_SERVER]: ["proj_remote"] }, tabs: [] },
  })
  await mockRemoteServer(page, {
    name: "Remote device",
    directory,
    project: project({ id: "proj_remote", directory, name: "shared" }),
    provider: provider(),
    sessions: [remote],
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)

  const sidebar = page.locator("#vertical-tabs-sidebar")
  const devices = page.getByRole("button", { name: "Choose a device", exact: true })
  const editor = page.locator('[data-component="composer-editor"]')
  // The status groups list the same conversations, so rows are scoped to the project's section.
  const shared = sidebar.getByRole("group", { name: "shared", exact: true }).locator("xpath=ancestor::section[1]")
  await expect(sidebar.getByRole("group", { name: "shared", exact: true })).toBeVisible()
  await expect(sidebar.getByRole("button", { name: "Remote conversation", exact: true })).toHaveCount(0)
  await shared.getByRole("button", { name: "Local conversation", exact: true }).click()
  await expect(page.getByRole("heading", { name: "Local conversation", exact: true })).toBeVisible({
    timeout: APP_READY_TIMEOUT,
  })
  await expect(editor).toBeEditable()
  await editor.fill("Local draft")
  await devices.click()
  await page.getByRole("menuitem", { name: "Remote device", exact: true }).click()
  await expect(sidebar.getByRole("group", { name: "shared", exact: true })).toBeVisible()
  await expect(sidebar.getByRole("button", { name: "Local conversation", exact: true })).toHaveCount(0)
  await shared.getByRole("button", { name: "Remote conversation", exact: true }).click()
  await expect(page.getByRole("heading", { name: "Remote conversation", exact: true })).toBeVisible({
    timeout: APP_READY_TIMEOUT,
  })
  await expect(editor).toBeEditable()
  await expect(editor).not.toContainText("Local draft")
  await editor.fill("Remote draft")
  await devices.click()
  // The local item always carries the "Current computer" subtitle, whichever device is selected.
  await page.getByRole("menuitem", { name: "This computer Current computer", exact: true }).click()
  await shared.getByRole("button", { name: "Local conversation", exact: true }).click()
  await expect(editor).toHaveText("Local draft")
  await devices.click()
  await page.getByRole("menuitem", { name: "Remote device", exact: true }).click()
  await shared.getByRole("button", { name: "Remote conversation", exact: true }).click()
  await expect(editor).toHaveText("Remote draft")
})

test("a same-named project on two computers keeps its own model and thinking level", async ({ page }) => {
  const directory = "C:/OpenCode/shared"
  const projectID = "proj_shared"
  const sessionID = "ses_shared"
  // Identical names, directory, project and session on both machines: only the server separates them.
  const model = { id: "shared-model", providerID: "opencode", variant: "balanced" }
  const variants = { low: {}, balanced: {}, high: {} }

  const conversation = () => ({
    id: sessionID,
    directory,
    projectID,
    title: "Shared conversation",
    model,
  })

  await mockWorkspace(page, {
    name: "shared",
    directory,
    project: { id: projectID },
    provider: provider({ id: "shared-model", name: "Local Model", variants }),
    sessions: [conversation()],
    seed: { usedProjects: { local: [projectID], [REMOTE_SERVER]: [projectID] }, tabs: [] },
  })
  await mockRemoteServer(page, {
    name: "Remote device",
    directory,
    project: project({ id: projectID, directory, name: "shared" }),
    provider: provider({ id: "shared-model", name: "Remote Model", variants }),
    sessions: [conversation()],
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)

  const sidebar = page.locator("#vertical-tabs-sidebar")
  const devices = page.getByRole("button", { name: "Choose a device", exact: true })
  const composer = page.locator('[data-component="composer"]')
  const control = page.locator('[data-action="composer-model"]')
  const variant = composer.getByRole("button", { name: "Choose model variant", exact: true })
  // The status groups list the same conversation, so rows are scoped to the project's section.
  const shared = sidebar.getByRole("group", { name: "shared", exact: true }).locator("xpath=ancestor::section[1]")

  await shared.getByRole("button", { name: "Shared conversation", exact: true }).click()
  await expect(page.getByRole("heading", { name: "Shared conversation", exact: true })).toBeVisible({
    timeout: APP_READY_TIMEOUT,
  })
  await expect(control).toContainText("Local Model")
  await expect(variant).toHaveText("balanced")
  await variant.click()
  // Named strengths show their published copy; only the custom "balanced" id stays raw.
  await page.getByRole("menuitemradio", { name: "High", exact: true }).click()
  await expect(variant).toHaveText("High")

  await devices.click()
  await page.getByRole("menuitem", { name: "Remote device", exact: true }).click()
  await shared.getByRole("button", { name: "Shared conversation", exact: true }).click()
  await expect(page.getByRole("heading", { name: "Shared conversation", exact: true })).toBeVisible({
    timeout: APP_READY_TIMEOUT,
  })
  await expect(control).toContainText("Remote Model")
  await expect(variant).toHaveText("balanced")
  await variant.click()
  await page.getByRole("menuitemradio", { name: "Low", exact: true }).click()
  await expect(variant).toHaveText("Low")

  await devices.click()
  // The local item always carries the "Current computer" subtitle, whichever device is selected.
  await page.getByRole("menuitem", { name: "This computer Current computer", exact: true }).click()
  await shared.getByRole("button", { name: "Shared conversation", exact: true }).click()
  await expect(control).toContainText("Local Model")
  await expect(variant).toHaveText("High")

  await devices.click()
  await page.getByRole("menuitem", { name: "Remote device", exact: true }).click()
  await shared.getByRole("button", { name: "Shared conversation", exact: true }).click()
  await expect(control).toContainText("Remote Model")
  await expect(variant).toHaveText("Low")
})

test("a disconnected remote keeps the draft and sends it once after reconnecting", async ({ page }) => {
  const draft = await openRemoteDraft(page)
  const prompts: unknown[] = []
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === `/api/session/${draft.sessionID}/prompt`)
      prompts.push(request.postDataJSON())
  })

  await draft.editor.fill("Keep this draft through the disconnect")
  const first = await draft.transport.waitForConnection()

  await setRemoteNetwork(page, false)
  await draft.transport.disconnect("Remote computer went offline")
  await expect(draft.editor).toHaveText("Keep this draft through the disconnect")
  expect(prompts).toEqual([])

  await setRemoteNetwork(page, true)
  await draft.transport.waitForConnection({ after: first.id })
  await expect(draft.editor).toHaveText("Keep this draft through the disconnect")
  expect(prompts).toEqual([])

  const sent = page.waitForRequest(
    (request) =>
      request.method() === "POST" && new URL(request.url()).pathname === `/api/session/${draft.sessionID}/prompt`,
  )

  await draft.submit.click()
  expect((await sent).postDataJSON()).toMatchObject({ text: "Keep this draft through the disconnect" })
  await expect(draft.editor).toBeEmpty()
  // A reconnect continues the conversation; it does not replay the draft that was waiting.
  expect(prompts).toHaveLength(1)
})

test("a disconnected remote refuses to send", async ({ page }) => {
  const draft = await openRemoteDraft(page)

  await draft.editor.fill("Do not send this while the computer is away")
  const first = await draft.transport.waitForConnection()

  await setRemoteNetwork(page, false)
  await draft.transport.disconnect("Remote computer went offline")
  await expect(draft.editor).toHaveText("Do not send this while the computer is away")
  // Sending is unavailable while the computer is away, and the draft stays in the composer.
  await expect(draft.submit).toBeDisabled()

  await setRemoteNetwork(page, true)
  await draft.transport.waitForConnection({ after: first.id })
})

test("a disconnected remote refuses question and permission answers until it reconnects", async ({ page }) => {
  const directory = "C:/OpenCode/remote-requests"
  const sessionID = "ses_remote_requests"
  const transport = await installSseTransport(page, { server: REMOTE_SERVER })

  const questionForm = {
    id: "frm_remote_offline",
    sessionID,
    title: "Questions",
    metadata: { kind: "question" },
    fields: [
      {
        key: "q0",
        type: "string",
        title: "Direction",
        options: [{ value: "minimal", label: "Minimal" }],
        custom: false,
      },
    ],
  }

  // The mock keeps listing a replied form until `forms` stops returning it, and a reconnect
  // re-syncs pending forms, so the answered question must drop out before the permission round.
  let questionReplied = false

  const formReplies: unknown[] = []
  const permissionReplies: unknown[] = []

  await mockWorkspace(page, {
    name: "Remote requests",
    sessions: [],
    seed: { usedProjects: { [REMOTE_SERVER]: ["proj_remote"] }, tabs: [] },
  })
  await mockRemoteServer(page, {
    name: "Remote device",
    directory,
    provider: provider(),
    sessions: [{ id: sessionID, title: "Waiting conversation", projectID: "proj_remote" }],
    forms: () => (questionReplied ? [] : [questionForm]),
    sessionPermissions: {
      [sessionID]: [
        {
          id: "perm_remote_offline",
          sessionID,
          action: "shell",
          resources: ["git status"],
          metadata: {},
          save: [],
        },
      ],
    },
    onFormReply: (reply) => {
      formReplies.push(reply.body)
      questionReplied = true
    },
    onPermissionReply: (reply) => permissionReplies.push(reply.body),
  })

  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  const sidebar = page.locator("#vertical-tabs-sidebar")
  const devices = page.getByRole("button", { name: "Choose a device", exact: true })
  // The local computer is selected: the waiting remote shows its count on the device button and on its menu row.
  await expect(devices.getByRole("img", { name: "1 waiting", exact: true })).toBeVisible()
  await devices.click()
  const remoteRow = page.getByRole("menuitem", { name: /^Remote device/ })
  await expect(remoteRow.getByRole("img", { name: "1 waiting", exact: true })).toBeVisible()
  await remoteRow.click()
  // Once the remote is selected, the count only covers the other computers, so the button shows none.
  await expect(devices.getByRole("img", { name: /waiting/ })).toHaveCount(0)
  // The status groups list the same conversation, so the row is scoped to the project's section.
  await sidebar
    .getByRole("group", { name: "remote-requests", exact: true })
    .locator("xpath=ancestor::section[1]")
    .getByRole("button", { name: "Waiting conversation", exact: true })
    .click()
  await expect(page.getByRole("heading", { name: "Waiting conversation", exact: true })).toBeVisible({
    timeout: APP_READY_TIMEOUT,
  })

  const question = page.locator('[data-component="session-question-dock"]')
  const permission = page.locator('[data-component="dock-prompt"][data-kind="permission"]')
  const answer = question.getByRole("button", { name: "Submit", exact: true })
  const confirm = permission.getByRole("button", { name: "Confirm", exact: true })
  const first = await transport.waitForConnection()

  // The deck draws only the front card: the permission waits behind the question.
  await expect(question).toBeVisible()
  await expect(permission).toHaveCount(0)
  await question.getByRole("option", { name: "Minimal", exact: true }).click()
  await expect(answer).toBeEnabled()

  await setRemoteNetwork(page, false)
  await transport.disconnect("Remote computer went offline")
  await expect(answer).toBeDisabled()
  expect(formReplies).toEqual([])
  expect(permissionReplies).toEqual([])

  await setRemoteNetwork(page, true)
  const reconnected = await transport.waitForConnection({ after: first.id })
  await expect(question.getByRole("option", { name: "Minimal", exact: true })).toHaveAttribute("aria-selected", "true")
  await expect(answer).toBeEnabled()

  const formReply = page.waitForRequest(
    (request) =>
      request.method() === "POST" &&
      new URL(request.url()).pathname === `/api/session/${sessionID}/form/frm_remote_offline/reply`,
  )

  await answer.click()
  expect((await formReply).postDataJSON()).toEqual({ answer: { q0: "minimal" } })
  // The server confirms the answer; only then does the deck advance to the permission.
  await transport.send({
    id: "evt_remote_form_replied",
    created: 1700000003000,
    type: "form.replied",
    location: { directory },
    data: { sessionID, id: "frm_remote_offline", answer: { q0: "minimal" } },
  })
  await expect(question).toHaveCount(0)

  // Answering the question reveals the permission card; the same contract holds for it.
  await expect(permission).toBeVisible()
  await permission.getByRole("radio", { name: "Allow once", exact: true }).click()
  await expect(confirm).toBeEnabled()

  await setRemoteNetwork(page, false)
  await transport.disconnect("Remote computer went offline")
  await expect(confirm).toBeDisabled()
  expect(permissionReplies).toEqual([])

  await setRemoteNetwork(page, true)
  await transport.waitForConnection({ after: reconnected.id })
  await expect(permission.getByRole("radio", { name: "Allow once", exact: true })).toBeChecked()
  await expect(confirm).toBeEnabled()

  const permissionReply = page.waitForRequest(
    (request) =>
      request.method() === "POST" &&
      new URL(request.url()).pathname === `/api/session/${sessionID}/permission/perm_remote_offline/reply`,
  )

  await confirm.click()
  expect((await permissionReply).postDataJSON()).toEqual({ decision: "once" })

  // Each answer reached the server once: reconnecting neither lost it nor replayed it.
  expect(formReplies).toHaveLength(1)
  expect(permissionReplies).toHaveLength(1)

  // Answered requests clear the count: back on the local computer, the remote no longer shows one.
  await devices.click()
  await page.getByRole("menuitem", { name: "This computer Current computer", exact: true }).click()
  await expect(devices.getByRole("img", { name: /waiting/ })).toHaveCount(0)
})

test("a long conversation title on a paired computer stays inside the sidebar", async ({ page }) => {
  const directory = "C:/OpenCode/remote-long-title"
  const title = "Investigate why the sidebar grows when a conversation title is much longer than the sidebar can show"

  await mockWorkspace(page, {
    name: "Remote long title",
    sessions: [],
    seed: { usedProjects: { [REMOTE_SERVER]: ["proj_remote"] }, tabs: [] },
  })
  await mockRemoteServer(page, {
    name: "Remote device",
    directory,
    provider: provider(),
    sessions: [{ id: "ses_remote_long_title", title, projectID: "proj_remote" }],
  })

  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  const sidebar = page.locator("#vertical-tabs-sidebar")
  await page.getByRole("button", { name: "Choose a device", exact: true }).click()
  await page.getByRole("menuitem", { name: "Remote device", exact: true }).click()
  // The status groups list the same conversation, so the row is scoped to the project's section.
  const remote = sidebar.getByRole("group", { name: "remote-long-title", exact: true }).locator("xpath=ancestor::section[1]")
  const row = remote.getByRole("button", { name: title, exact: true })
  const newSession = remote.getByRole("button", { name: "New session", exact: true })
  await expect(row).toBeVisible()
  await expect(newSession).toBeVisible()

  // The project row and its button must lie within the sidebar, not only be in the viewport.
  await expect
    .poll(async () => {
      const [edge, rowBox, buttonBox] = await Promise.all([
        sidebar.boundingBox(),
        row.boundingBox(),
        newSession.boundingBox(),
      ])

      if (!edge || !rowBox || !buttonBox) return false

      const right = edge.x + edge.width

      return rowBox.x + rowBox.width <= right && buttonBox.x + buttonBox.width <= right
    })
    .toBe(true)
})

test("More opens Computers and servers on its own, listing the remote computer", async ({ page }) => {
  await page.setViewportSize({ width: 1286, height: 852 })
  await mockWorkspace(page, {
    name: "Computers",
    sessions: [],
    seed: { tabs: [], settings: { appearance: { conversationSidebar: true } } },
  })
  await mockRemoteServer(page, {
    name: "Remote device",
    directory: "C:/OpenCode/remote-computers",
    provider: provider(),
    sessions: [],
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable()

  await page.getByRole("button", { name: "More", exact: true }).click()
  await page.getByRole("menuitem", { name: "Computers and servers", exact: true }).click()
  const settings = page.getByTestId("settings-screen")
  await expect(settings.getByRole("heading", { name: "Computers and servers", exact: true })).toBeVisible()
  // A standalone page has no settings navigation.
  await expect(settings.getByRole("tab")).toHaveCount(0)
  await expect(settings.getByRole("region", { name: "Remote device", exact: true })).toBeVisible()

  await settings.getByRole("button", { name: "Close", exact: true }).click()
  await expect(settings).toBeHidden()
  await page.keyboard.press("Control+,")
  await expect(settings.getByRole("tab", { name: "Preferences", exact: true })).toBeVisible()
  await expect(settings.getByRole("tab", { name: "Devices and connections", exact: true })).toHaveCount(0)
})

// A remote computer with one idle conversation, already opened through the desktop device menu.
async function openRemoteDraft(page: Page) {
  const sessionID = "ses_remote_draft"
  const transport = await installSseTransport(page, { server: REMOTE_SERVER })

  await mockWorkspace(page, {
    name: "Remote draft",
    sessions: [],
    seed: { usedProjects: { [REMOTE_SERVER]: ["proj_remote"] }, tabs: [] },
  })
  await mockRemoteServer(page, {
    name: "Remote device",
    directory: "C:/OpenCode/remote-draft",
    provider: provider(),
    sessions: [{ id: sessionID, title: "Draft conversation", projectID: "proj_remote" }],
  })

  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await page.getByRole("button", { name: "Choose a device", exact: true }).click()
  await page.getByRole("menuitem", { name: "Remote device", exact: true }).click()
  // The status groups list the same conversation, so the row is scoped to the project's section.
  await page
    .locator("#vertical-tabs-sidebar")
    .getByRole("group", { name: "remote-draft", exact: true })
    .locator("xpath=ancestor::section[1]")
    .getByRole("button", { name: "Draft conversation", exact: true })
    .click()
  await expect(page.getByRole("heading", { name: "Draft conversation", exact: true })).toBeVisible({
    timeout: APP_READY_TIMEOUT,
  })

  const editor = page.locator('[data-component="composer-editor"]')
  await expect(editor).toBeEditable({ timeout: APP_READY_TIMEOUT })

  return { sessionID, transport, editor, submit: page.locator('[data-action="composer-submit"]') }
}
