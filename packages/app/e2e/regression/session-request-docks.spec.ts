import type { OpenCodeEvent } from "@opencode/client/promise"
import { expect, test, type Page } from "@playwright/test"
import { SERVER, sessionHref } from "../utils/app"
import { installSseTransport } from "../utils/sse-transport"
import { expectSessionTitle } from "../utils/waits"
import { mockWorkspace, type WorkspaceInput } from "../utils/workspace"

const directory = "C:/OpenCode/RequestDocks"

const sessionID = "ses_request_docks"

const title = "Request dock regression"

// The status groups list the same conversations as the project section, so rows are scoped to the project's section.
function conversationRow(page: Page) {
  return page
    .locator("#vertical-tabs-sidebar")
    .getByRole("group", { name: "RequestDocks", exact: true })
    .locator("xpath=ancestor::section[1]")
    .getByRole("button", { name: title, exact: true })
}

for (const decision of ["once", "reject"] as const) {
  test(`deck: answering the question reveals the permission, then it resolves: ${decision}`, async ({ page }) => {
    const replies: unknown[] = []
    const transport = await installSseTransport(page, { server: SERVER, retry: 20 })
    await mockWorkspace(page, {
      name: "RequestDocks",
      directory,
      sessions: [{ id: sessionID, title }],
      forms: [includeForm("frm_both_permission_first")],
      sessionPermissions: {
        [sessionID]: [
          { id: "perm_both", sessionID, action: "shell", resources: ["git status"], metadata: {}, save: [] },
        ],
      },
      onPermissionReply: (reply) => replies.push(reply.body),
    })
    await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
    await conversationRow(page).click()
    await transport.waitForConnection()
    await expectSessionTitle(page, title)

    const question = page.locator('[data-component="dock-prompt"][data-kind="question"]')
    const permission = page.locator('[data-component="dock-prompt"][data-kind="permission"]')
    const editor = page.locator('[data-component="composer-editor"]')
    // Only the front card of the deck is drawn; the permission waits behind it.
    await expect(question).toBeVisible()
    await expect(permission).toHaveCount(0)
    await expect(editor).toBeVisible()
    await expect(editor.locator("xpath=ancestor::*[@inert]")).toHaveCount(1)
    await question.getByRole("option", { name: "Changed files", exact: true }).click()
    await question.getByRole("textbox", { name: "Type your own answer…", exact: true }).fill("Keep this answer")
    await expect(question.getByRole("textbox", { name: "Type your own answer…", exact: true })).toHaveValue(
      "Keep this answer",
    )
    const reply = waitForReply(page, "frm_both_permission_first")
    await question.getByRole("button", { name: "Submit", exact: true }).click()
    expect((await reply).postDataJSON()).toEqual({ answer: { q0: ["files", "Keep this answer"] } })
    await transport.send({
      id: "evt_both_form_replied",
      created: 1700000003000,
      type: "form.replied",
      location: { directory },
      data: { sessionID, id: "frm_both_permission_first", answer: { q0: ["files", "Keep this answer"] } },
    })
    await expect(question).toHaveCount(0)
    await expect(permission).toBeVisible()
    await expect(permission.getByRole("button", { name: "Confirm", exact: true })).toBeDisabled()
    await expect(permission.getByRole("radio", { name: "Allow always", exact: true })).toHaveCount(0)
    await permission.getByRole("radio", { name: decision === "once" ? "Allow once" : "Deny", exact: true }).click()
    await permission.getByRole("button", { name: "Confirm", exact: true }).dblclick()
    await expect(permission).toHaveCount(0)
    expect(replies).toEqual([{ decision }])
  })
}

test("deck: answering the multi-question card reveals the permission and keeps the composer draft", async ({ page }) => {
  const transport = await installSseTransport(page, { server: SERVER, retry: 20 })
  const replies: unknown[] = []

  const form: Extract<OpenCodeEvent, { type: "form.created" }>["data"]["form"] = {
    id: "frm_both_question_first",
    sessionID,
    title: "Questions",
    metadata: { kind: "question" },
    fields: [
      { key: "q0", type: "string", title: "Direction", options: [{ value: "minimal", label: "Minimal" }], custom: true },
      {
        key: "q1",
        type: "multiselect",
        title: "Include",
        description: "Which supporting surfaces should remain visible?",
        options: [{ value: "files", label: "Changed files" }, { value: "terminal", label: "Terminal" }],
        custom: true,
      },
    ],
  }

  const request = { id: "perm_both_scoped", sessionID, action: "shell", resources: ["git diff"], metadata: {}, save: ["git diff *"] }
  await mockWorkspace(page, {
    name: "RequestDocks",
    directory,
    sessions: [{ id: sessionID, title }],
    forms: [],
    sessionPermissions: { [sessionID]: [] },
    onPermissionReply: (reply) => replies.push(reply.body),
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await conversationRow(page).click()
  await transport.waitForConnection()
  await expectSessionTitle(page, title)
  const question = page.locator('[data-component="dock-prompt"][data-kind="question"]')
  const permission = page.locator('[data-component="dock-prompt"][data-kind="permission"]')
  const editor = page.locator('[data-component="composer-editor"]')
  await expect(editor).toBeEditable()
  await editor.fill("A draft to keep")
  await transport.send({
    id: "evt_both_form_created",
    created: 1700000001000,
    type: "form.created",
    location: { directory },
    data: { form },
  })
  await transport.send({
    id: "evt_both_permission_asked",
    created: 1700000002000,
    type: "permission.asked",
    location: { directory },
    data: request,
  })
  // Deck: the question is the front card; the permission is not drawn until the question is answered.
  await expect(question).toBeVisible()
  await expect(permission).toHaveCount(0)
  await expect(editor).toBeVisible()
  await expect(editor.locator("xpath=ancestor::*[@inert]")).toHaveCount(1)
  await expect(editor).toHaveText("A draft to keep")
  await question.getByRole("option", { name: "Minimal", exact: true }).click()
  await question.getByRole("button", { name: "Next", exact: true }).click()
  await question.getByRole("option", { name: "Changed files", exact: true }).click()
  await question.getByRole("textbox", { name: "Type your own answer…", exact: true }).fill("Extra context")
  await question.getByRole("button", { name: "Back", exact: true }).click()
  await expect(question.getByRole("option", { name: "Minimal", exact: true })).toHaveAttribute("aria-selected", "true")
  await question.getByRole("button", { name: "Next", exact: true }).click()
  await expect(question.getByRole("textbox", { name: "Type your own answer…", exact: true })).toHaveValue("Extra context")
  await expect(question.getByRole("option", { name: "Changed files", exact: true })).toHaveAttribute("aria-selected", "true")
  const reply = waitForReply(page, "frm_both_question_first")
  await question.getByRole("button", { name: "Submit", exact: true }).click()
  expect((await reply).postDataJSON()).toEqual({ answer: { q0: "minimal", q1: ["files", "Extra context"] } })
  await transport.send({
    id: "evt_both_question_replied",
    created: 1700000003000,
    type: "form.replied",
    location: { directory },
    data: { sessionID, id: "frm_both_question_first", answer: { q0: "minimal", q1: ["files", "Extra context"] } },
  })
  await expect(question).toHaveCount(0)
  // Resolving the front card reveals the permission that was waiting behind it.
  await expect(permission).toBeVisible()
  await expect(permission.getByRole("radio", { name: "Allow always", exact: true })).toBeVisible()
  await expect(permission.getByText("git diff *", { exact: true })).toBeVisible()
  await expect(permission.getByRole("button", { name: "Confirm", exact: true })).toBeDisabled()
  await permission.getByRole("radio", { name: "Allow once", exact: true }).click()
  await permission.getByRole("button", { name: "Confirm", exact: true }).dblclick()
  await expect(permission).toHaveCount(0)
  expect(replies).toEqual([{ decision: "once" }])
  await expect(editor).toBeEditable()
  await expect(editor).toHaveText("A draft to keep")
  await editor.fill("A draft to keep and continue")
  await expect(editor).toHaveText("A draft to keep and continue")
})

test("ignores one question of a three-question card, answers the rest, and replies with the ignored marker", async ({
  page,
}) => {
  await mockServer(page, {
    forms: [
      {
        id: "frm_question_per_ignore",
        sessionID,
        title: "Questions",
        metadata: { kind: "question" },
        fields: [
          {
            key: "q0",
            type: "string",
            title: "Direction",
            description: "Which direction?",
            options: [{ value: "minimal", label: "Minimal" }],
            custom: true,
          },
          {
            key: "q1",
            type: "multiselect",
            title: "Include",
            description: "Which surfaces?",
            options: [
              { value: "files", label: "Changed files" },
              { value: "terminal", label: "Terminal" },
            ],
            custom: true,
          },
          {
            key: "q2",
            type: "string",
            title: "Release",
            description: "Which release?",
            options: [{ value: "next", label: "This release" }],
            custom: true,
          },
        ],
      },
    ],
  })
  await page.goto(sessionHref(sessionID))
  await expectSessionTitle(page, title)

  const question = page.locator('[data-component="dock-prompt"][data-kind="question"]')
  const ignore = question.getByRole("button", { name: "Ignore", exact: true })
  const next = question.getByRole("button", { name: "Next", exact: true })

  await question.getByRole("option", { name: "Minimal", exact: true }).click()
  await next.click()

  // Ignoring the second question collapses it with its marker kept; the card moves on to the rest.
  await ignore.click()
  await expect(question.locator('[data-slot="question-progress-segment"][data-ignored="true"]')).toHaveCount(1)
  await expect(next).toHaveCount(0)
  await expect(question.getByRole("button", { name: "Send", exact: true })).toBeVisible()

  // The ignored question keeps its marker and its undo, and its answers stay hidden while ignored.
  await question.getByRole("button", { name: "Question 2", exact: true }).click()
  await expect(question.locator('[data-slot="question-ignored"]')).toBeVisible()
  await expect(question.getByRole("option", { name: "Changed files", exact: true })).toHaveCount(0)
  await question.getByRole("button", { name: "Undo", exact: true }).click()
  await expect(question.locator('[data-slot="question-ignored"]')).toHaveCount(0)
  await expect(question.getByRole("option", { name: "Changed files", exact: true })).toBeVisible()

  await ignore.click()
  await question.getByRole("option", { name: "This release", exact: true }).click()

  const reply = waitForReply(page, "frm_question_per_ignore")
  await question.getByRole("button", { name: "Send", exact: true }).click()
  expect((await reply).postDataJSON()).toEqual({ answer: { q0: "minimal", q2: "next" }, ignored: ["q1"] })
})

test("dismissing the whole card cancels the form without answering it", async ({ page }) => {
  await mockServer(page, { forms: [includeForm("frm_question_whole_dismiss")] })
  await page.goto(sessionHref(sessionID))
  await expectSessionTitle(page, title)

  const question = page.locator('[data-component="dock-prompt"][data-kind="question"]')
  const cancellations: string[] = []
  const replies: string[] = []
  page.on("request", (request) => {
    const url = new URL(request.url())

    if (request.method() === "DELETE" && url.pathname === `/api/session/${sessionID}/form/frm_question_whole_dismiss`)
      cancellations.push(request.url())

    if (request.method() === "POST" && url.pathname.endsWith("/form/frm_question_whole_dismiss/reply"))
      replies.push(request.url())
  })

  await question.getByRole("button", { name: "Dismiss", exact: true }).click()

  await expect.poll(() => cancellations.length).toBe(1)
  expect(replies).toEqual([])
})

test("centers a typed own answer in its row and shows the edit icon", async ({ page }) => {
  const transport = await installSseTransport(page, { server: SERVER, retry: 20 })
  await mockWorkspace(page, {
    name: "RequestDocks",
    directory,
    sessions: [{ id: sessionID, title }],
    forms: [
      {
        id: "frm_question_own_answer",
        sessionID,
        title: "Questions",
        metadata: { kind: "question" },
        fields: [
          {
            key: "q0",
            type: "string",
            title: "Direction",
            options: [
              { value: "minimal", label: "Minimal" },
              { value: "extended", label: "Extended" },
            ],
            custom: true,
          },
        ],
      },
    ],
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await conversationRow(page).click()
  await transport.waitForConnection()
  await expectSessionTitle(page, title)

  const question = page.locator('[data-component="dock-prompt"][data-kind="question"]')
  const row = question.locator('[data-slot="windows-question-custom-row"]')
  const input = question.getByRole("textbox", { name: "Type your own answer…", exact: true })
  const toggle = question.locator('[data-slot="windows-question-custom-toggle"]')

  await input.fill("A short answer")
  // The chosen own answer is drawn with the edit icon and the row's inset ring, not a radio mark.
  await expect(row).toHaveAttribute("data-chosen", "true")
  await expect(toggle.locator('[data-slot="icon-svg"] use')).toHaveAttribute("href", /edit/)
  await expect(toggle.locator('[data-slot="windows-question-mark"]')).toHaveCount(0)
  // The 24px field is centered in the 36px row, so a one-line answer sits on the row's middle.
  await expect(row).toHaveCSS("height", "36px")
  await expect
    .poll(() =>
      row.evaluate((element) => {
        const box = element.getBoundingClientRect()
        const field = element.querySelector('[data-slot="windows-question-custom"]')!.getBoundingClientRect()

        return Math.abs(field.top + field.height / 2 - (box.top + box.height / 2))
      }),
    )
    .toBeLessThanOrEqual(1)
})

test("shows a pending question dock", async ({ page }) => {
  await mockServer(page, {
    forms: [
      {
        id: "frm_question_request",
        sessionID,
        title: "Questions",
        metadata: { kind: "question" },
        fields: [
          {
            key: "q0",
            type: "string",
            title: "Implementation",
            description: "Which implementation should be used?",
            options: [
              { value: "minimal", label: "Minimal", description: "Use the smallest correct change" },
              { value: "extended", label: "Extended", description: "Include additional behavior" },
            ],
            custom: true,
          },
        ],
      },
    ],
  })

  await page.goto(sessionHref(sessionID))
  await expectSessionTitle(page, title)

  const question = page.locator('[data-component="dock-prompt"][data-kind="question"]')
  const minimal = question.getByRole("option", { name: /Minimal/ })
  await expect(question.getByText("Which implementation should be used?")).toBeVisible()
  await expect(question.getByRole("listbox")).toBeFocused()
  await expect(minimal).toBeVisible()
  await expect(question.getByRole("option", { name: /Extended/ })).toBeVisible()
  await expect(question.getByRole("button", { name: "Dismiss", exact: true })).toBeVisible()
  await expect(page.locator('[data-component="composer"]')).toHaveCount(0)

  const rejectRequests: string[] = []
  page.on("request", (request) => {
    if (
      request.method() === "DELETE" &&
      new URL(request.url()).pathname === `/api/session/${sessionID}/form/frm_question_request`
    )
      rejectRequests.push(request.url())
  })

  const replies: string[] = []
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname.endsWith("/form/frm_question_request/reply"))
      replies.push(request.url())
  })

  await minimal.click()
  await expect(minimal).toHaveAttribute("aria-selected", "true")
  expect(replies).toEqual([])

  const reply = waitForReply(page, "frm_question_request")
  await question.getByRole("button", { name: "Send", exact: true }).click()
  expect((await reply).postDataJSON()).toEqual({ answer: { q0: "minimal" } })
  expect(rejectRequests).toEqual([])
})

test("replies with predefined choices and the edited custom multiselect answer", async ({ page }) => {
  await mockServer(page, {
    forms: [includeForm("frm_question_multiselect")],
  })

  await page.goto(sessionHref(sessionID))
  await expectSessionTitle(page, title)
  const question = page.locator('[data-component="dock-prompt"][data-kind="question"]')
  const list = question.getByRole("listbox")
  const files = question.getByRole("option", { name: "Changed files", exact: true })
  const terminal = question.getByRole("option", { name: "Terminal", exact: true })
  const custom = question.getByRole("checkbox", { name: "Type your answer…", exact: true })
  const input = question.getByRole("textbox", { name: "Type your answer…", exact: true })
  const cancellations: string[] = []
  page.on("request", (request) => {
    if (
      request.method() === "DELETE" &&
      new URL(request.url()).pathname === `/api/session/${sessionID}/form/frm_question_multiselect`
    )
      cancellations.push(request.url())
  })

  await expect(files).toHaveAttribute("aria-selected", "false")
  await files.click()
  await input.fill("Original custom answer")
  await expect(custom).toBeChecked()
  await expect(files).toHaveAttribute("aria-selected", "true")
  await terminal.click()
  await expect(terminal).toHaveAttribute("aria-selected", "true")
  await expect(custom).toBeChecked()

  await custom.click()
  await expect(custom).not.toBeChecked()
  await expect(input).toHaveValue("Original custom answer")
  await expect(files).toHaveAttribute("aria-selected", "true")
  await expect(terminal).toHaveAttribute("aria-selected", "true")
  await input.focus()
  await expect(custom).not.toBeChecked()
  await custom.click()
  await expect(custom).toBeChecked()
  await expect(input).toHaveValue("Original custom answer")

  await input.fill("Updated custom answer")
  await input.press("Escape")
  await expect(list).toBeFocused()
  await expect(input).toHaveValue("Updated custom answer")
  await expect(custom).toBeChecked()
  await expect(files).toHaveAttribute("aria-selected", "true")
  await expect(terminal).toHaveAttribute("aria-selected", "true")
  expect(cancellations).toEqual([])

  const reply = waitForReply(page, "frm_question_multiselect")
  await list.press("Control+Enter")
  expect((await reply).postDataJSON()).toEqual({ answer: { q0: ["files", "terminal", "Updated custom answer"] } })
  expect(cancellations).toEqual([])
})

const includeForm = (id: string) => ({
  id,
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
})

const waitForReply = (page: Page, id: string) =>
  page.waitForRequest(
    (request) =>
      request.method() === "POST" && new URL(request.url()).pathname === `/api/session/${sessionID}/form/${id}/reply`,
  )

test.describe("question dock keys", () => {
  test("Enter submits a multiselect answer, and Shift+Enter marks answers and breaks custom lines", async ({
    page,
  }) => {
    await mockServer(page, {
      forms: [includeForm("frm_question_enter")],
    })
    await page.goto(sessionHref(sessionID))
    await expectSessionTitle(page, title)

    const question = page.locator('[data-component="dock-prompt"][data-kind="question"]')
    const list = question.getByRole("listbox")
    const files = question.getByRole("option", { name: "Changed files", exact: true })
    const terminal = question.getByRole("option", { name: "Terminal", exact: true })
    const custom = question.getByRole("checkbox", { name: "Type your answer…", exact: true })
    const input = question.getByRole("textbox", { name: "Type your answer…", exact: true })
    const send = question.getByRole("button", { name: "Send", exact: true })

    await expect(send).toHaveAttribute("aria-keyshortcuts", "Enter Meta+Enter Control+Enter")
    await expect(list).toBeFocused()
    await list.press("Shift+Enter")
    await expect(files).toHaveAttribute("aria-selected", "true")
    await list.press("ArrowDown")
    await list.press("Shift+Enter")
    await list.press("Shift+Enter")
    await expect(terminal).toHaveAttribute("aria-selected", "false")

    const height = await input.evaluate((el) => el.getBoundingClientRect().height)
    await input.click()
    await input.pressSequentially("First line")
    await input.press("Shift+Enter")
    await input.pressSequentially("Second line")
    await expect(input).toHaveValue("First line\nSecond line")
    await expect(custom).toBeChecked()
    expect(await input.evaluate((el) => el.getBoundingClientRect().height)).toBeGreaterThan(height)

    const reply = waitForReply(page, "frm_question_enter")
    await input.press("Enter")
    expect((await reply).postDataJSON()).toEqual({ answer: { q0: ["files", "First line\nSecond line"] } })
  })

  test("Enter on a highlighted answer submits the answers marked so far", async ({ page }) => {
    await mockServer(page, {
      forms: [includeForm("frm_question_enter_option")],
    })
    await page.goto(sessionHref(sessionID))
    await expectSessionTitle(page, title)

    const question = page.locator('[data-component="dock-prompt"][data-kind="question"]')
    const list = question.getByRole("listbox")
    const terminal = question.getByRole("option", { name: "Terminal", exact: true })

    await expect(list).toBeFocused()
    await list.press("ArrowDown")
    await list.press("Space")
    await expect(terminal).toHaveAttribute("aria-selected", "true")
    await list.press("ArrowUp")

    const reply = waitForReply(page, "frm_question_enter_option")
    await list.press("Enter")
    expect((await reply).postDataJSON()).toEqual({ answer: { q0: ["terminal"] } })
  })

  test("Enter on a single-choice answer picks it and submits", async ({ page }) => {
    await mockServer(page, {
      forms: [
        {
          id: "frm_question_single_enter",
          sessionID,
          title: "Questions",
          metadata: { kind: "question" },
          fields: [
            {
              key: "q0",
              type: "string",
              title: "Implementation",
              description: "Which implementation should be used?",
              options: [
                { value: "minimal", label: "Minimal" },
                { value: "extended", label: "Extended" },
              ],
              custom: true,
            },
          ],
        },
      ],
    })
    await page.goto(sessionHref(sessionID))
    await expectSessionTitle(page, title)

    const list = page.locator('[data-component="dock-prompt"][data-kind="question"]').getByRole("listbox")
    await expect(list).toBeFocused()
    await list.press("ArrowDown")

    const reply = waitForReply(page, "frm_question_single_enter")
    await list.press("Enter")
    expect((await reply).postDataJSON()).toEqual({ answer: { q0: "extended" } })
  })

  test("a number only picks a single-choice answer until Send is pressed", async ({ page }) => {
    await mockServer(page, {
      forms: [
        {
          id: "frm_question_single_number",
          sessionID,
          title: "Questions",
          metadata: { kind: "question" },
          fields: [
            {
              key: "q0",
              type: "string",
              title: "Implementation",
              description: "Which implementation should be used?",
              options: [
                { value: "minimal", label: "Minimal" },
                { value: "extended", label: "Extended" },
              ],
              custom: true,
            },
          ],
        },
      ],
    })
    await page.goto(sessionHref(sessionID))
    await expectSessionTitle(page, title)

    const question = page.locator('[data-component="dock-prompt"][data-kind="question"]')
    const list = question.getByRole("listbox")
    await expect(list).toBeFocused()

    await list.press("2")
    await expect(question.getByRole("option", { name: /Extended/ })).toHaveAttribute("aria-selected", "true")
    await expect(question).toBeVisible()

    const reply = waitForReply(page, "frm_question_single_number")
    await question.getByRole("button", { name: "Send", exact: true }).click()
    expect((await reply).postDataJSON()).toEqual({ answer: { q0: "extended" } })
  })

  test("on the classic dock with Cmd/Ctrl+Enter set to submit, Enter marks answers and breaks custom lines", async ({
    page,
  }) => {
    await mockServer(page, {
      forms: [includeForm("frm_question_mod_enter")],
      seed: { settings: { general: { questionComposer: false, questionSubmitKey: "mod+enter" } } },
    })
    await page.goto(sessionHref(sessionID))
    await expectSessionTitle(page, title)

    const question = page.locator('[data-component="dock-prompt"][data-kind="question"]')
    const files = question.getByRole("checkbox", { name: "Changed files", exact: true })
    const input = question.getByRole("textbox", { name: "Type your own answer…", exact: true })
    const submit = question.getByRole("button", { name: "Submit", exact: true })
    const replies: unknown[] = []
    page.on("request", (request) => {
      if (
        request.method() === "POST" &&
        new URL(request.url()).pathname === `/api/session/${sessionID}/form/frm_question_mod_enter/reply`
      )
        replies.push(request.postDataJSON())
    })

    await expect(submit).toHaveAttribute("aria-keyshortcuts", "Meta+Enter Control+Enter")
    await files.press("Enter")
    await expect(files).toBeChecked()

    await input.click()
    await input.pressSequentially("One")
    await input.press("Enter")
    await input.pressSequentially("Two")
    await expect(input).toHaveValue("One\nTwo")
    expect(replies).toEqual([])

    const reply = waitForReply(page, "frm_question_mod_enter")
    await input.press("Control+Enter")
    expect((await reply).postDataJSON()).toEqual({ answer: { q0: ["files", "One\nTwo"] } })
  })

  test("the New question UI sends with Enter whatever the submit key setting", async ({ page }) => {
    await mockServer(page, {
      forms: [includeForm("frm_question_ignores_key")],
      seed: { settings: { general: { questionSubmitKey: "mod+enter" } } },
    })
    await page.goto(sessionHref(sessionID))
    await expectSessionTitle(page, title)

    const question = page.locator('[data-component="dock-prompt"][data-kind="question"]')
    const input = question.getByRole("textbox", { name: "Type your answer…", exact: true })

    await expect(question.getByRole("button", { name: "Send", exact: true })).toHaveAttribute(
      "aria-keyshortcuts",
      "Enter Meta+Enter Control+Enter",
    )
    await input.click()
    await input.pressSequentially("One")
    await input.press("Shift+Enter")
    await input.pressSequentially("Two")
    await expect(input).toHaveValue("One\nTwo")

    const reply = waitForReply(page, "frm_question_ignores_key")
    await input.press("Enter")
    expect((await reply).postDataJSON()).toEqual({ answer: { q0: ["One\nTwo"] } })
  })

  test("refits a wrapped custom answer when the dock narrows and widens", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 })
    await mockServer(page, {
      forms: [includeForm("frm_question_resize")],
    })
    await page.goto(sessionHref(sessionID))

    const input = page.getByRole("textbox", { name: "Type your answer…", exact: true })

    await expect(input).toBeEditable()
    await input.evaluate((el) => el.getBoundingClientRect())
    await page.evaluate(() => document.fonts.ready)
    await input.fill(
      "A wrapping answer with enough text to take several lines when the question dock becomes narrow. ".repeat(3),
    )

    // The custom-answer mark grows into the footer after typing; measure only after its width settles.
    const mark = page.getByRole("checkbox", { name: "Type your answer…", exact: true })
    await expect(mark).toBeChecked()
    await mark.hover()
    const wide = await input.evaluate((el) => el.clientHeight)

    await page.setViewportSize({ width: 560, height: 1000 })
    await expect.poll(() => input.evaluate((el) => el.clientHeight)).toBeGreaterThan(wide)
    await expect.poll(() => input.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0)

    await page.setViewportSize({ width: 1440, height: 1000 })
    await expect.poll(() => input.evaluate((el) => el.clientHeight)).toBe(wide)
  })
})

test("keeps a choice when a custom answer with its value is turned off, and replies once", async ({ page }) => {
  const form = includeForm("frm_question_once")

  const replies: unknown[] = []
  const transport = await installSseTransport(page, { server: SERVER, retry: 20 })
  await mockServer(page, { forms: () => (replies.length > 0 ? [] : [form]) })
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      new URL(request.url()).pathname === `/api/session/${sessionID}/form/frm_question_once/reply`
    )
      replies.push(request.postDataJSON())
  })
  await page.goto(sessionHref(sessionID))
  await transport.waitForConnection()
  await expectSessionTitle(page, title)

  const question = page.locator('[data-component="dock-prompt"][data-kind="question"]')
  const files = question.getByRole("option", { name: "Changed files", exact: true })
  const custom = question.getByRole("checkbox", { name: "Type your answer…", exact: true })
  const input = question.getByRole("textbox", { name: "Type your answer…", exact: true })
  const send = question.getByRole("button", { name: "Send", exact: true })
  const dismiss = question.getByRole("button", { name: "Dismiss", exact: true })

  await files.click()
  await input.fill("files")
  await expect(custom).toBeChecked()
  await custom.click()
  await expect(custom).not.toBeChecked()
  await expect(files).toHaveAttribute("aria-selected", "true")

  const reply = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname === `/api/session/${sessionID}/form/frm_question_once/reply`,
  )

  await send.click()
  expect((await reply).request().postDataJSON()).toEqual({ answer: { q0: ["files"] } })

  // The server has the answer but has not announced the form settled yet, so nothing can send it again.
  await expect(send).toBeDisabled()
  await expect(dismiss).toBeDisabled()
  await expect(files).toHaveAttribute("aria-disabled", "true")

  await transport.send({
    id: "evt_form_replied_once",
    created: 1700000003000,
    type: "form.replied",
    location: { directory },
    data: { sessionID, id: "frm_question_once", answer: { q0: ["files"] } },
  })
  await expect(question).toHaveCount(0)
  expect(replies).toEqual([{ answer: { q0: ["files"] } }])
})

test("shows a pending permission dock", async ({ page }) => {
  const replies: { sessionID: string; permissionID: string; body: unknown }[] = []
  await mockServer(page, {
    onPermissionReply: (reply) => replies.push(reply),
    sessionPermissions: {
      [sessionID]: [
        {
          id: "permission-request",
          sessionID,
          permission: "shell",
          patterns: ["git status", "git diff"],
          metadata: {},
          always: ["git status *", "git diff *"],
        },
      ],
    },
  })

  await page.goto(sessionHref(sessionID))
  await expectSessionTitle(page, title)

  const permission = page.locator('[data-component="dock-prompt"][data-kind="permission"]')
  await expect(permission).toBeVisible()
  await expect(permission.getByText("Run shell commands", { exact: true })).toBeVisible()
  await expect(permission.getByText("git status")).toBeVisible()
  await expect(permission.getByText("git diff")).toBeVisible()
  await expect(permission.getByRole("radio")).toHaveText(["Allow once", "Allow always", "Deny"])
  await expect(permission.locator('[data-slot="permission-footer-actions"] button')).toHaveCount(1)
  await expect(page.locator('[data-component="composer"]')).toHaveCount(0)

  const confirm = permission.getByRole("button", { name: "Confirm", exact: true })
  await expect(confirm).toBeDisabled()
  await permission.getByRole("radio", { name: "Deny" }).click()
  await permission.getByRole("radio", { name: "Allow once" }).click()
  await expect(permission.getByRole("radio", { name: "Allow once" })).toBeChecked()
  await expect(permission.getByRole("radio", { name: "Deny" })).not.toBeChecked()
  expect(replies).toEqual([])

  const reply = page.waitForResponse((response) => response.request().method() === "POST")
  await confirm.click()
  const response = await reply
  expect(new URL(response.url()).pathname).toBe(`/api/session/${sessionID}/permission/permission-request/reply`)
  expect(response.request().postDataJSON()).toEqual({ decision: "once" })
  expect(response.status()).toBe(204)
  expect(replies).toEqual([{ sessionID, permissionID: "permission-request", body: { decision: "once" } }])
  await expect(permission).toHaveCount(0)
  await expect(page.locator('[data-component="composer"]')).toBeVisible()
})

test("scrolls a long permission resource list within the dock", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const patterns = Array.from({ length: 40 }, (_, index) => `echo step-${index + 1}`)
  await mockServer(page, {
    sessionPermissions: {
      [sessionID]: [{ id: "permission-long", sessionID, permission: "shell", patterns, metadata: {}, always: [] }],
    },
  })

  await page.goto(sessionHref(sessionID))
  await expectSessionTitle(page, title)

  const permission = page.locator('[data-component="dock-prompt"][data-kind="permission"]')
  const list = permission.locator('[data-slot="permission-patterns"]')
  await expect(list.locator("code")).toHaveCount(patterns.length)
  await expect(permission.getByRole("button", { name: "Confirm", exact: true })).toBeInViewport()

  const size = await list.evaluate((element) => ({ client: element.clientHeight, scroll: element.scrollHeight }))
  expect(size.scroll).toBeGreaterThan(size.client)
  expect(size.client).toBeLessThanOrEqual(240)

  await list.evaluate((element) => element.scrollTo({ top: element.scrollHeight }))
  await expect(list.getByText("echo step-40", { exact: true })).toBeInViewport()
  await expect(permission.getByRole("button", { name: "Confirm", exact: true })).toBeInViewport()
})

test("sends one permission reply and closes the dock when it lands, before permission.replied", async ({ page }) => {
  await mockServer(page, {
    sessionPermissions: {
      [sessionID]: [
        {
          id: "permission-request",
          sessionID,
          permission: "shell",
          patterns: ["git status"],
          metadata: {},
          always: ["git status *"],
        },
      ],
    },
  })
  const replies: unknown[] = []
  const released = Promise.withResolvers<void>()
  // Answers without the `permission.replied` event the server also publishes, so only the reply can close the dock.
  await page.route(/\/api\/session\/ses_request_docks\/permission\/permission-request\/reply/, async (route) => {
    if (route.request().method() !== "POST") return route.fallback()
    replies.push(route.request().postDataJSON())
    await released.promise
    await route.fulfill({ status: 204 })
  })

  await page.goto(sessionHref(sessionID))
  await expectSessionTitle(page, title)

  const permission = page.locator('[data-component="dock-prompt"][data-kind="permission"]')
  await permission.getByRole("radio", { name: "Allow once" }).click()
  await permission.getByRole("button", { name: "Confirm", exact: true }).dblclick()
  await expect.poll(() => replies.length).toBe(1)

  await expect(permission.getByRole("button", { name: "Confirm", exact: true })).toBeDisabled()

  for (const name of ["Deny", "Allow always", "Allow once"])
    await expect(permission.getByRole("radio", { name, exact: true })).toBeDisabled()

  released.resolve()
  await expect(permission).toHaveCount(0)
  await expect(page.locator('[data-component="composer"]')).toBeVisible()
  await expect(page.getByText("Request failed", { exact: true })).toHaveCount(0)
  expect(replies).toEqual([{ decision: "once" }])
})

test("shows an auto-accepted permission in the dock once its replies stop answering", async ({ page }) => {
  const permissionID = "permission-hung"
  const attempts = { count: 0 }
  await page.clock.install()
  await mockWorkspace(page, {
    name: "RequestDocks",
    directory,
    sessions: [{ id: sessionID, title }],
    sessionPermissions: {
      [sessionID]: [
        { id: permissionID, sessionID, action: "shell", resources: ["git status"], metadata: {}, save: [] },
      ],
    },
    seed: { settings: { permissions: { autoApprove: true } } },
  })
  // Every reply reaches the server and never answers.
  await page.route(new RegExp(`/api/session/${sessionID}/permission/${permissionID}/reply(\\?|$)`), (route) => {
    if (route.request().method() !== "POST") return route.fallback()
    attempts.count++
  })

  await page.goto(sessionHref(sessionID))
  await expectSessionTitle(page, title)
  const permission = page.locator('[data-component="dock-prompt"][data-kind="permission"]')

  // Each reply times out, then the next one starts after its retry delay.
  await expect.poll(() => attempts.count).toBe(1)
  await page.clock.fastForward(15_000)
  await page.clock.fastForward(1_000)
  await expect.poll(() => attempts.count).toBe(2)
  await page.clock.fastForward(15_000)
  await page.clock.fastForward(2_000)
  await expect.poll(() => attempts.count).toBe(3)
  await expect(permission).toHaveCount(0)

  await page.clock.fastForward(15_000)
  await expect(permission.getByText("git status")).toBeVisible()
  expect(attempts.count).toBe(3)
})

test("keeps a typed MCP elicitation answer across a session switch and submits it once", async ({ page }) => {
  const other = { id: "ses_request_docks_other", title: "Other request session" }

  const form = {
    id: "frm_mcp_draft",
    sessionID,
    title: "Deploy",
    metadata: { kind: "mcp-elicitation", server: "release" },
    fields: [{ key: "env", type: "string", title: "Environment" }],
  }

  const replies: unknown[] = []
  await mockWorkspace(page, {
    name: "RequestDocks",
    directory,
    sessions: [{ id: sessionID, title }, other],
    forms: () => (replies.length > 0 ? [] : [form]),
    onFormReply: (reply) => replies.push(reply.body),
    seed: { tabs: [sessionID, other.id] },
  })

  await page.goto(sessionHref(sessionID))
  await expectSessionTitle(page, title)
  const dock = page.locator('[data-component="session-elicitation-dock"]')
  const input = dock.getByRole("textbox", { name: "Environment", exact: true })
  await input.fill("staging")

  await page.locator(`[data-titlebar-tab-slot]:has(a[href="${sessionHref(other.id)}"])`).click()
  await expectSessionTitle(page, other.title)
  await expect(dock).toHaveCount(0)
  await page.locator(`[data-titlebar-tab-slot]:has(a[href="${sessionHref(sessionID)}"])`).click()
  await expectSessionTitle(page, title)
  await expect(input).toHaveValue("staging")

  await dock.getByRole("button", { name: "Submit", exact: true }).dblclick()
  await expect(dock).toHaveCount(0)
  await expect(page.locator('[data-component="composer"]')).toBeVisible()
  expect(replies).toEqual([{ answer: { env: "staging" } }])
})

test("gives a Location elicitation's hung reply back after 30 s and closes it on form.replied", async ({ page }) => {
  const form = {
    id: "frm_mcp_global",
    sessionID: "global",
    title: "Deploy",
    metadata: { kind: "mcp-elicitation", server: "release" },
    fields: [{ key: "env", type: "string", title: "Environment" }],
  }

  const replies: { body: unknown; directory: string | undefined }[] = []
  const transport = await installSseTransport(page, { server: SERVER, retry: 20 })
  await page.clock.install()
  await mockServer(page, { forms: [form] })
  // The server takes the reply and never answers it.
  await page.route(/\/api\/session\/global\/form\/frm_mcp_global\/reply(\?|$)/, (route) => {
    if (route.request().method() !== "POST") return route.fallback()
    replies.push({ body: route.request().postDataJSON(), directory: route.request().headers()["x-opencode-directory"] })
  })

  await page.goto(sessionHref(sessionID))
  await transport.waitForConnection()
  await expectSessionTitle(page, title)
  const dock = page.locator('[data-component="session-elicitation-dock"]')
  const input = dock.getByRole("textbox", { name: "Environment", exact: true })
  const submit = dock.getByRole("button", { name: "Submit", exact: true })
  await input.fill("prod")

  await submit.dblclick()
  await expect.poll(() => replies.length).toBe(1)
  await expect(submit).toBeDisabled()
  expect(replies).toEqual([{ body: { answer: { env: "prod" } }, directory: encodeURIComponent(directory) }])

  await page.clock.fastForward(30_000)
  await expect(submit).toBeEnabled()
  await expect(input).toHaveValue("prod")
  await expect(page.getByText("Request failed", { exact: true })).toBeVisible()

  await transport.send({
    id: "evt_form_replied_global",
    created: 1700000004000,
    type: "form.replied",
    location: { directory },
    data: { sessionID: "global", id: "frm_mcp_global", answer: { env: "prod" } },
  })
  await expect(dock).toHaveCount(0)
  await expect(page.locator('[data-component="composer"]')).toBeVisible()
  expect(replies).toHaveLength(1)
})

test("names the MCP tool, the hook's message and the full input in the permission dock", async ({ page }) => {
  const body = "x".repeat(3000)
  await mockServer(page, {
    sessionPermissions: {
      [sessionID]: [
        {
          id: "permission-request",
          sessionID,
          action: "linear_save_comment",
          resources: ["*"],
          save: ["*"],
          metadata: { input: { issueId: "ENG-1", labels: ["bug"], body } },
          message: "Posts a comment on a Linear issue",
        },
      ],
    },
  })

  await page.goto(sessionHref(sessionID))
  await expectSessionTitle(page, title)

  const permission = page.locator('[data-component="dock-prompt"][data-kind="permission"]')
  const input = permission.locator('[data-slot="permission-input"]')
  await expect(permission.getByText("linear_save_comment")).toBeVisible()
  await expect(permission.getByText("Posts a comment on a Linear issue")).toBeVisible()
  await expect(input.getByText("issueId: ENG-1")).toBeVisible()
  await expect(input.getByText('labels: ["bug"]')).toBeVisible()
  // The user approves these arguments, so a long one stays whole and scrolls inside the dock instead of being cut
  await expect(input.getByText(`body: ${body}`, { exact: true })).toBeVisible()
  await expect.poll(() => input.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true)
  // "Allow always" saves the wildcard, so its scope stays visible next to this call's input
  await expect(permission.locator('[data-slot="permission-patterns"]').getByText("*", { exact: true })).toBeVisible()
})

test("loads a running subagent's question without polling idle subagents on every update", async ({ page }) => {
  const runningID = "ses_request_running_subagent"
  const idleIDs = Array.from({ length: 20 }, (_, index) => `ses_request_idle_${index}`)

  const workspace = await mockWorkspace(page, {
    name: "RequestDocks",
    directory,
    sessions: [
      { id: sessionID, title },
      { id: runningID, title: "Running subagent", parentID: sessionID },
      ...idleIDs.map((id) => ({ id, title: id, parentID: sessionID })),
    ],
    seed: { tabs: [sessionID] },
    // The mock reports a Session with a pending form as running.
    forms: [
      {
        id: "frm_subagent_question",
        sessionID: runningID,
        title: "Questions",
        metadata: { kind: "question" },
        fields: [{ key: "q0", type: "string", title: "Direction", description: "Which way should the subagent go?" }],
      },
    ],
  })

  // Idle subagents whose worktrees were deleted; a failed read is retried on its next sync.
  await page.route(/\/api\/session\/ses_request_idle_\d+\/form$/, (route) =>
    route.fulfill({ status: 404, json: { message: "Location not found" } }),
  )

  const forms: string[] = []
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname

    if (request.method() === "GET" && path.startsWith("/api/session/") && path.endsWith("/form")) forms.push(path)
  })

  await page.goto(sessionHref(sessionID))
  await expectSessionTitle(page, title)
  await expect(
    page.locator('[data-component="dock-prompt"][data-kind="question"]').getByText("Which way should the subagent go?"),
  ).toBeVisible()

  // Every session update used to re-request the forms of the whole subagent tree.
  await workspace.push(
    [...idleIDs, sessionID].map(
      (id, index) =>
        // SAFETY: the fixture event matches the generated OpenCodeEvent shape for its type.
        ({
          id: `evt_request_rename_${index}`,
          created: index + 2,
          type: "session.renamed",
          durable: { aggregateID: id, seq: 1, version: 1 },
          data: { sessionID: id, title: id === sessionID ? "Renamed request docks" : `${id} renamed` },
        }) as OpenCodeEvent,
    ),
  )
  await expect(page.getByRole("heading", { name: "Renamed request docks", exact: true })).toBeVisible()
  expect(forms.toSorted()).toEqual([`/api/session/${runningID}/form`, `/api/session/${sessionID}/form`].toSorted())
})

test("recovers a running child session's permission on load and across reconnects without polling idle subagents", async ({
  page,
}) => {
  const childID = "ses_request_running_child"
  const idleIDs = Array.from({ length: 5 }, (_, index) => `ses_request_idle_perm_${index}`)
  const replies: { sessionID: string; permissionID: string; body: unknown }[] = []
  const child = { idle: false }

  const childPermission = (id: string, command: string) => ({
    id,
    sessionID: childID,
    action: "shell",
    resources: [command],
    metadata: {},
    save: [],
  })

  const childPermissions = [childPermission("perm_child_initial", "git status")]

  const sessionPermissions = {
    [sessionID]: [],
    [childID]: childPermissions,
  }

  const transport = await installSseTransport(page, { server: SERVER, retry: 20 })
  await mockWorkspace(page, {
    name: "RequestDocks",
    directory,
    sessions: [
      { id: sessionID, title },
      { id: childID, title: "Running child", parentID: sessionID },
      ...idleIDs.map((id) => ({ id, title: id, parentID: sessionID })),
    ],
    seed: { tabs: [sessionID] },
    sessionStatus: () => ({ [childID]: { type: child.idle ? "idle" : "running" } }),
    sessionPermissions,
    onPermissionReply: (reply) => replies.push(reply),
  })

  // Idle subagents whose worktrees were deleted must not be polled for permissions.
  await page.route(/\/api\/session\/ses_request_idle_perm_\d+\/permission$/, (route) =>
    route.fulfill({ status: 404, json: { message: "Location not found" } }),
  )

  const permissionGets: string[] = []
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname

    if (request.method() === "GET" && path.startsWith("/api/session/") && path.endsWith("/permission"))
      permissionGets.push(path)
  })

  await page.goto(sessionHref(sessionID))
  const first = await transport.waitForConnection()
  await expectSessionTitle(page, title)

  const permission = page.locator('[data-component="dock-prompt"][data-kind="permission"]')
  const composer = page.locator('[data-component="composer"]')
  await expect(permission).toBeVisible()
  await expect(permission.getByText("git status")).toBeVisible()
  await expect(composer).toHaveCount(0)

  // Resolved while offline and the child finished: reconnect must clear the cached request.
  childPermissions.length = 0
  child.idle = true
  await transport.disconnect()
  const second = await transport.waitForConnection({ after: first.id })
  await expect(permission).toHaveCount(0)
  await expect(composer).toBeVisible()

  // Asked while offline with no `permission.asked` event: reconnect must recover it for the child.
  child.idle = false
  childPermissions.push(childPermission("perm_child_reconnect", "git diff"))
  await transport.disconnect()
  await transport.waitForConnection({ after: second.id })
  await expect(permission).toBeVisible()
  await expect(permission.getByText("git diff")).toBeVisible()

  const reply = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname === `/api/session/${childID}/permission/perm_child_reconnect/reply`,
  )

  await permission.getByRole("radio", { name: "Allow once" }).click()
  await permission.getByRole("button", { name: "Confirm", exact: true }).click()
  expect((await reply).status()).toBe(204)
  expect(replies).toEqual([{ sessionID: childID, permissionID: "perm_child_reconnect", body: { decision: "once" } }])
  await expect(permission).toHaveCount(0)
  await expect(composer).toBeVisible()
  expect(permissionGets.filter((path) => path.includes("ses_request_idle_perm_"))).toEqual([])
})

test("restores the draft caret before typing after a request dock closes", async ({ page }) => {
  const transport = await installSseTransport(page, { server: SERVER, retry: 20 })
  await mockServer(page, { forms: [] })
  await page.goto(sessionHref(sessionID))
  await transport.waitForConnection()
  await expectSessionTitle(page, title)

  const editor = page.locator('[data-component="composer-editor"][contenteditable="true"]')
  const draft = "keep the caret at the end"

  const caret = () =>
    editor.evaluate((element) => {
      const selection = window.getSelection()

      if (!selection?.rangeCount || !element.contains(selection.anchorNode)) return -1
      const range = selection.getRangeAt(0).cloneRange()
      range.selectNodeContents(element)
      range.setEnd(selection.anchorNode!, selection.anchorOffset)

      return range.toString().length
    })

  await editor.fill(draft)
  // The editor places the caret after the filled text; move it only from that known position.
  await expect.poll(caret).toBe(draft.length)

  for (let index = 0; index < 4; index++) await page.keyboard.press("ArrowLeft")
  const cursor = draft.length - 4
  await expect.poll(caret).toBe(cursor)
  await transport.send({
    id: "evt_form_created",
    created: 1700000001000,
    type: "form.created",
    location: { directory },
    data: {
      form: {
        id: "frm_question_caret",
        sessionID,
        title: "Questions",
        metadata: { kind: "question", tool: { messageID: "message-caret", id: "call-caret" } },
        fields: [
          {
            key: "q0",
            type: "string",
            title: "Continue",
            description: "Continue?",
            options: [{ value: "yes", label: "Yes", description: "Continue the session" }],
            custom: true,
          },
        ],
      },
    },
  })
  const question = page.locator('[data-component="dock-prompt"][data-kind="question"]')
  await expect(question).toBeVisible()
  await expect(editor).toHaveCount(0)

  await transport.send({
    id: "evt_form_cancelled",
    created: 1700000002000,
    type: "form.cancelled",
    location: { directory },
    data: { sessionID, id: "frm_question_caret" },
  })
  await expect(question).toHaveCount(0)
  await expect(editor).toBeVisible()
  await page.keyboard.press("x")

  await expect(editor).toHaveText(`${draft.slice(0, cursor)}x${draft.slice(cursor)}`)
})

function mockServer(
  page: Page,
  requests: Pick<WorkspaceInput, "sessionPermissions" | "onPermissionReply" | "forms" | "seed">,
) {
  return mockWorkspace(page, { name: "RequestDocks", directory, sessions: [{ id: sessionID, title }], ...requests })
}
