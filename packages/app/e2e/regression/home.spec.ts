import type { OpenCodeEvent } from "@opencode/client/promise"
import { expect, test, type Page } from "@playwright/test"
import {
  expectPath,
  holdRoute,
  NO_PROVIDER,
  project,
  provider,
  REMOTE_SERVER,
  seed,
  SERVER,
  session,
  sessionHref,
  T0,
} from "../utils/app"
import { mockOpenCodeServer, mockServers, type MockServerConfig } from "../utils/mock-server"
import { fixture, mockStressTimeline } from "../utils/session-fixture"
import { mockRemoteServer, mockWorkspace, newSessionLocation } from "../utils/workspace"
import { APP_READY_TIMEOUT, expectAppVisible } from "../utils/waits"

test.use({ serviceWorkers: "block" })

test("browser startup splash plays once per tab session and never blocks input", async ({ page }) => {
  await mockWorkspace(page, {
    name: "WebSplash",
    sessions: [{ id: "ses_web_splash", title: "Splash session" }],
    seed: { tabs: [] },
  })
  // The real web entry (not the windows-menu harness) is what mounts the startup veil.
  await page.goto(sessionHref("ses_web_splash"))
  const splash = page.locator('[data-component="web-splash"]')
  await expect(splash).toBeVisible()
  await expect(page.getByRole("button", { name: "Home", exact: true })).toBeVisible()
  await expect(splash).toHaveCount(0)
  // Same tab session: a reload must not replay the veil.
  await page.reload()
  await expect(page.getByRole("button", { name: "Home", exact: true })).toBeVisible()
  await expect(splash).toHaveCount(0)
})

test("desktop Home does not open a draft while the project list is still loading", async ({ page }) => {
  const alpha = project({ id: "proj_home_pending", name: "Project Pending", directory: "C:/OpenCode/ProjectPending" })
  await mockWorkspace(page, {
    name: "ProjectPending",
    project: alpha,
    sessions: [{ id: "ses_pending_project", title: "Pending project conversation" }],
    seed: {
      tabs: [],
      usedProjects: { local: [alpha.id] },
      settings: { appearance: { conversationSidebar: true }, general: { showAgentPicker: true } },
    },
  })
  // A first paint that reads the project list before it arrives must neither suspend Home nor throw.
  const failures: string[] = []
  page.on("pageerror", (error) => failures.push(error.message))
  const projects = await holdRoute(page, (url) => url.pathname === "/api/project")
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await expect(page.getByRole("button", { name: "Home", exact: true })).toBeVisible()
  await projects.arrived

  // No project answer yet: Home still paints its own page, and no draft opens with an empty directory.
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible()
  await expect(page.locator('[data-component="new-session"]')).toHaveCount(0)
  await expect(page.locator("[data-component=composer-editor]")).toHaveCount(0)

  projects.release()
  await expect(page.locator('[data-component="new-session"]')).toBeVisible({ timeout: APP_READY_TIMEOUT })
  await expect(newSessionLocation(page)).toContainText("Project Pending")
  const controls = page.locator('[data-component="new-session"] [data-slot="composer-controls"]')
  await expect(controls.getByRole("button", { name: "Choose agent", exact: true })).toBeVisible()
  await expect(controls.locator('[data-action="composer-model"]')).toBeVisible()
  expect(failures).toEqual([])
})

test("the home brand glyph keeps its natural proportions inside its 82px frame in light and dark", async ({ page }) => {
  await page.setViewportSize({ width: 1286, height: 852 })
  await mockStressTimeline(page)
  await seed(page, { usedProjects: { local: [fixture.project.id] }, tabs: [] })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: fixture.serverKey })}`)
  await expect(page.locator('[data-component="new-session"]')).toBeVisible({ timeout: APP_READY_TIMEOUT })

  const glyph = async () =>
    page.evaluate(async () => {
      const svg = document.querySelector('[data-component="new-session"] .brand-lockup svg')!
      // SAFETY: the selector matches the SVG brand mark that BeanMark renders for the home lockup.
      const clone = svg.cloneNode(true) as SVGSVGElement
      clone.setAttribute("width", "82")
      clone.setAttribute("height", "82")
      const image = new Image()
      image.src = URL.createObjectURL(
        new Blob([new XMLSerializer().serializeToString(clone)], { type: "image/svg+xml" }),
      )
      await image.decode()
      const canvas = document.createElement("canvas")
      canvas.width = 82
      canvas.height = 82
      const context = canvas.getContext("2d")!
      context.drawImage(image, 0, 0, 82, 82)
      const data = context.getImageData(0, 0, 82, 82).data
      let left = 82
      let top = 82
      let right = -1
      let bottom = -1

      for (let y = 0; y < 82; y++) {
        for (let x = 0; x < 82; x++) {
          if (data[(y * 82 + x) * 4 + 3] > 8) {
            left = Math.min(left, x)
            top = Math.min(top, y)
            right = Math.max(right, x)
            bottom = Math.max(bottom, y)
          }
        }
      }

      const box = svg.getBoundingClientRect()
      const wordmark = svg.parentElement!.querySelector("b")!
      const subtitle = wordmark.querySelector("span")!
      const name = getComputedStyle(wordmark)
      const small = getComputedStyle(subtitle)

      return {
        frame: [Math.round(box.width), Math.round(box.height)],
        paint: [right - left + 1, bottom - top + 1],
        wordmark: [name.fontSize, name.fontWeight],
        subtitle: [small.fontSize, small.fontWeight, small.letterSpacing],
        filter: getComputedStyle(svg).filter,
      }
    })

  for (const scheme of ["light", "dark"] as const) {
    await page.evaluate((scheme) => document.documentElement.setAttribute("data-color-scheme", scheme), scheme)
    const result = await glyph()
    const { filter, ...geometry } = result
    expect(geometry).toEqual({
      frame: [82, 82],
      paint: [52, 63],
      wordmark: ["31px", "650"],
      subtitle: ["15px", "500", "0.525px"],
    })
    expect(filter).toContain(scheme === "light" ? "drop-shadow" : "invert(1)")

    if (scheme === "light") expect(filter).not.toContain("invert")
  }
})

test("desktop Home opens a usable composer when the server has no project", async ({ page }) => {
  // A fresh server lists nothing yet: the home draft still needs an agent and a model, so it opens the directory the
  // server runs in instead of a draft that cannot load either.
  await mockOpenCodeServer(page, {
    provider: provider(),
    pageMessages: () => ({ items: [] }),
    directory: "C:/OpenCode/NoProject",
    project: project({ id: "proj_none", name: "NoProject", directory: "C:/OpenCode/NoProject" }),
    projects: [],
    sessions: [],
  })
  await seed(page, { usedProjects: { local: [] }, tabs: [], settings: { general: { showAgentPicker: true } } })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)

  const draft = page.locator('[data-component="new-session"]')
  await expect(draft).toBeVisible({ timeout: APP_READY_TIMEOUT })
  await expect(draft.getByRole("button", { name: "New project" })).toBeVisible()
  const controls = draft.locator('[data-slot="composer-controls"]')
  await expect(controls.getByRole("button", { name: "Choose agent", exact: true })).toHaveText("build")
  await expect(controls.locator('[data-action="composer-model"]')).toBeVisible()
})

test("desktop Home opens the first server project when this client has used none", async ({ page }) => {
  const alpha = project({
    id: "proj_home_first",
    name: "First Project",
    directory: "C:/OpenCode/FirstProject",
    time: { created: T0, updated: T0, active: T0 + 2 },
  })

  const beta = project({
    id: "proj_home_second",
    name: "Second Project",
    directory: "C:/OpenCode/SecondProject",
    time: { created: T0, updated: T0, active: T0 + 1 },
  })

  await mockOpenCodeServer(page, {
    provider: provider(),
    pageMessages: () => ({ items: [] }),
    directory: alpha.worktree,
    project: alpha,
    projects: [alpha, beta],
    sessions: [
      session({
        id: "ses_first_alpha",
        title: "Alpha conversation",
        directory: alpha.worktree,
        projectID: alpha.id,
        time: { created: T0, updated: T0 + 4 },
      }),
      session({
        id: "ses_first_beta",
        title: "Beta conversation",
        directory: beta.worktree,
        projectID: beta.id,
        time: { created: T0, updated: T0 + 3 },
      }),
      session({
        id: "ses_first_archived",
        title: "Archived conversation",
        directory: alpha.worktree,
        projectID: alpha.id,
        time: { created: T0, updated: T0 + 5, archived: T0 + 6 },
      }),
    ],
  })
  await seed(page, {
    usedProjects: { local: [] },
    tabs: [],
    settings: { appearance: { conversationSidebar: true }, general: { showAgentPicker: true } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)

  // No used project: Home opens the first project the server lists, with a usable composer rather than a landing page.
  const draft = page.locator('[data-component="new-session"]')
  await expect(draft).toBeVisible({ timeout: APP_READY_TIMEOUT })
  await expect(newSessionLocation(page)).toContainText("First Project")
  const controls = draft.locator('[data-slot="composer-controls"]')
  await expect(controls.getByRole("button", { name: "Choose agent", exact: true })).toHaveText("build")
  await expect(controls.locator('[data-action="composer-model"]')).toBeVisible()

  // Recent conversations span the server's projects and leave archived ones out.
  const recent = page.getByRole("region", { name: "Recent conversations", exact: true })
  await expect(recent.getByRole("button")).toHaveCount(2)
  await expect(recent.getByRole("button", { name: /Alpha conversation/ })).toBeVisible()
  await expect(recent.getByRole("button", { name: /Beta conversation/ })).toBeVisible()
  await expect(recent.getByRole("button", { name: /Archived conversation/ })).toHaveCount(0)
})

test("desktop Home opens the server's first project and lists conversations across projects", async ({ page }) => {
  const sessions = ["alpha", "beta"].map((name) =>
    session({
      id: `ses_first_home_${name}`,
      title: `${name} private conversation`,
      directory: `C:/OpenCode/${name}`,
      projectID: `proj_${name}`,
      time: { created: T0, updated: T0 + 1 },
    }),
  )

  await homeProjects(page, [entry("alpha", 2), entry("beta", 1)], { sessions, provider: provider() })
  await seed(page, { usedProjects: { local: [] }, tabs: [] })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)

  const main = page.getByRole("main")
  const editor = main.locator('[data-component="composer-editor"]')
  const recent = main.getByRole("region", { name: "Recent conversations", exact: true })

  // Home opens the draft directly for the project the server lists first, with its composer and the recent list.
  await expect(editor).toBeEditable({ timeout: APP_READY_TIMEOUT })
  await expect(newSessionLocation(page)).toContainText("alpha")
  await expect(main.getByRole("button", { name: "Add project", exact: true })).toHaveCount(0)
  await expect(recent.getByRole("button")).toHaveCount(2)
  await expect(recent.getByRole("button", { name: /alpha private conversation/ })).toBeVisible()
  await expect(recent.getByRole("button", { name: /beta private conversation/ })).toBeVisible()
})

test("desktop Home lists the four newest conversations across projects and opens one", async ({ page }) => {
  const listed = [entry("alpha", 3), entry("beta", 2), entry("closed", 1), entry("unused", 4)]

  const sessions = [
    ...[1, 2, 3, 4, 5].map((index) =>
      session({
        id: `ses_desktop_recent_${index}`,
        title: `Recent ${index}`,
        directory: `C:/OpenCode/${index % 2 ? "alpha" : "beta"}`,
        projectID: `proj_${index % 2 ? "alpha" : "beta"}`,
        time: { created: T0, updated: T0 + 100 - index },
      }),
    ),
    session({
      id: "ses_desktop_archived",
      title: "Archived conversation",
      directory: "C:/OpenCode/alpha",
      projectID: "proj_alpha",
      time: { created: T0, updated: T0 + 200, archived: T0 + 201 },
    }),
    ...["closed", "unused"].map((name) =>
      session({
        id: `ses_desktop_${name}`,
        title: `${name} conversation`,
        directory: `C:/OpenCode/${name}`,
        projectID: `proj_${name}`,
        time: { created: T0, updated: T0 + 150 },
      }),
    ),
  ]

  await homeProjects(page, listed, { sessions, provider: provider() })
  await seed(page, { usedProjects: { local: ["proj_alpha", "proj_beta"] }, tabs: [] })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)

  const recent = page.getByRole("region", { name: "Recent conversations", exact: true })
  await page.getByRole("group", { name: "closed", exact: true }).getByRole("button", { name: "closed", exact: true }).click({ button: "right" })
  await page.getByRole("menuitem", { name: "Close project", exact: true }).click()
  await recent.getByRole("button", { name: /Recent 2/ }).click()
  await expect(page.locator("[data-session-title]").getByRole("heading", { level: 1 })).toHaveText("Recent 2")
  await expect(page.locator("#vertical-tabs-sidebar").getByRole("button", { name: "Recent 2", exact: true })).toHaveAttribute("aria-current", "page")
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable({ timeout: APP_READY_TIMEOUT })
  await page.locator("#vertical-tabs-sidebar").getByRole("button", { name: "Home", exact: true }).click()
  await expect(recent.getByRole("button")).toHaveText([
    /unused conversation.*unused/,
    /Recent 1.*alpha/,
    /Recent 2.*beta/,
    /Recent 3.*alpha/,
  ])
})

const row = (page: Page, title: string) =>
  page.locator('[data-component="home-session-row"]').filter({ hasText: title })

async function openHome(page: Page, input: Parameters<typeof mockStressTimeline>[1] = {}) {
  await mockStressTimeline(page, input)
  await seed(page, { usedProjects: { local: [fixture.project.id] } })
  await page.goto("/")
}

test("Home projects, utility rows, search and recent sessions show keyboard focus", async ({ page }) => {
  const workspace = await mockWorkspace(page, { name: "HomeFocus" })

  await seed(page, { usedProjects: { local: [workspace.projectID] } })
  await page.goto("/")

  const projects = page.getByRole("complementary", { name: "Projects" })

  const viewport = page.getByRole("main").getByRole("region", { name: "scrollable content", exact: true })

  const projectButton = projects.getByRole("button", { name: /HomeFocus/ })

  const automations = projects.getByRole("button", { name: "Automations", exact: true })

  const settings = projects.getByRole("button", { name: "Settings", exact: true })

  const help = projects.getByRole("button", { name: "Help", exact: true })

  await expect(projectButton).toBeVisible()
  await expect(viewport).toHaveAttribute("tabindex", "-1")
  await projects.getByRole("button", { name: "Add project", exact: true }).press("Tab")
  await expect(projectButton).toBeFocused()
  await expect
    .poll(() =>
      projectButton.evaluate((button) => {
        const row = button.closest("[data-home-row]")

        return row && getComputedStyle(row, "::after").outlineStyle
      }),
    )
    .toBe("solid")

  // The two project row actions come before the utility buttons, which start with Automations.
  await page.keyboard.press("Tab")
  await page.keyboard.press("Tab")
  await page.keyboard.press("Tab")
  await expect(automations).toBeFocused()
  await expect(automations).toHaveCSS("outline-style", "solid")
  await page.keyboard.press("Tab")
  await expect(settings).toBeFocused()
  await expect(settings).toHaveCSS("outline-style", "solid")
  await expect(settings).not.toHaveCSS("transition-property", /\b(all|outline)\b/)
  await page.keyboard.press("Tab")
  await expect(help).toBeFocused()
  await expect(help).toHaveCSS("outline-style", "solid")

  const search = page.getByRole("textbox", { name: "Search sessions", exact: true })

  const field = page.locator('[data-slot="home-session-search-field"]')

  // A text field shows its caret and background, not a ring.
  await page.keyboard.press("Tab")
  await expect(search).toBeFocused()
  await expect(field).toHaveCSS("outline-style", "none")

  const recent = page.getByRole("region", { name: "Recent sessions" })

  const sessionRow = row(page, "HomeFocus")

  await sessionRow.hover()
  await expect(sessionRow).toHaveCSS("outline-style", "none")
  await recent.getByRole("button", { name: "New session", exact: true }).press("Tab")
  await expect(sessionRow).toBeFocused()
  await expect(sessionRow).toHaveCSS("outline-style", "solid")
  await expect(sessionRow).toHaveCSS("outline-offset", "-2px")

  await page.setViewportSize({ width: 1280, height: 200 })
  await expect.poll(() => viewport.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true)
  await expect(viewport).toHaveAttribute("tabindex", "-1")
  await projects.getByRole("button", { name: "Add project", exact: true }).press("Shift+Tab")
  await expect(viewport).not.toBeFocused()

  // A click still focuses the list so the keyboard can scroll it, without a ring around the whole area.
  await viewport.click({ position: { x: 4, y: 4 } })
  await expect(viewport).toBeFocused()
  await expect(viewport).toHaveCSS("outline-style", "none")
  await page.keyboard.press("PageDown")
  await expect.poll(() => viewport.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
})

test("Home keeps the session list in every interface mode", async ({ page }) => {
  const earlier = { id: "ses_home_earlier", title: "Finished earlier" }
  await mockWorkspace(page, { name: "Home", sessions: [earlier] })
  await page.goto("/")
  const search = page.getByRole("textbox", { name: /Search sessions/ })
  await expect(search).toBeVisible()
  await expect(row(page, earlier.title)).toBeVisible()

  // The Inbox mode moves session tabs into the sidebar inbox; Home stays the session list.
  for (const mode of ["Side tabs", "Inbox", "Top tabs"]) {
    await page.keyboard.press("Control+,")
    const settings = page.getByTestId("settings-screen")
    const option = settings.getByRole("radio", { name: mode, exact: true })
    await settings
      .getByRole("group", { name: "Interface layout", exact: true })
      .getByText(mode, { exact: true })
      .click()
    await expect(option).toBeChecked()
    await settings.getByRole("button", { name: "Back to app", exact: true }).click()
    await expect(page).toHaveURL("/")
    await expect(search).toBeVisible()
    await expect(row(page, earlier.title)).toBeVisible()
  }
})

test("choosing Customize replaces Home with Settings in desktop side tabs", async ({ page }) => {
  await mockWorkspace(page, {
    name: "Website",
    sessions: [],
    seed: { settings: { appearance: { tabLayout: "vertical", conversationSidebar: false } } },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  const sidebar = page.locator("#vertical-tabs-sidebar")

  const main = page.getByRole("main")

  await expect(sidebar.getByRole("button", { name: "Home", exact: true })).toBeVisible()
  await main.getByRole("button", { name: "Settings", exact: true }).click()
  await main.getByRole("tab", { name: "Experimental", exact: true }).click()
  await main.locator('[data-action="settings-sidebar-organize"]').click()
  await page.getByRole("option", { name: "Customize", exact: true }).click()
  await expect(sidebar.getByRole("button", { name: "Home", exact: true })).toHaveCount(0)
  await main.getByRole("button", { name: "Back to app", exact: true }).click()
  await expect(main.getByRole("button", { name: "New session", exact: true })).toBeVisible()
  await expect(sidebar.getByRole("button", { name: "View options", exact: true })).toBeVisible()
  await sidebar.getByRole("button", { name: "Settings", exact: true }).click()
  await expect(page.getByTestId("settings-screen")).toBeVisible()
})

test("a working Home session keeps its project avatar and shows its activity ring at the end of the row", async ({
  page,
}) => {
  const working = { id: "ses_home_working", title: "Working session" }
  const idle = { id: "ses_home_idle", title: "Idle session" }
  await mockWorkspace(page, {
    name: "HomeActivity",
    sessions: [working, idle],
    sessionStatus: { [working.id]: { type: "running" } },
  })
  await page.goto("/")
  const ring = row(page, working.title).locator('[data-component="activity-ring"]')
  await expect(ring).toBeVisible()
  await expect(row(page, working.title).locator('[data-component="project-avatar-v2"]')).toBeVisible()
  await expect(row(page, idle.title).locator('[data-component="activity-ring"]')).toHaveCount(0)

  // The ring trails the title rather than standing in for the avatar.
  const title = await row(page, working.title).getByText(working.title, { exact: true }).boundingBox()
  const box = await ring.boundingBox()
  expect(box!.x).toBeGreaterThan(title!.x + title!.width)
})

test("Home lists projects and sessions when stored state hides every server", async ({ page }) => {
  await mockStressTimeline(page)
  await seed(page, { usedProjects: { local: [fixture.project.id] } })
  // A second seed merges into the server entry the first one wrote.
  await seed(page, { storage: { "opencode.global.dat:server": { hidden: { [fixture.serverKey]: true } } } })
  await page.goto("/")

  await expect(
    page.locator('[data-component="home-project-row"]').filter({ hasText: fixture.project.name }),
  ).toBeVisible()
  await expect(row(page, fixture.expected.targetTitle)).toBeVisible()
})

test("the session context menu renames, exports, and deletes a Home session", async ({ page }) => {
  await openHome(page)
  const target = row(page, fixture.expected.targetTitle)
  await expect(target).toBeVisible()

  await target.focus()
  await target.press("Shift+F10")
  await expect(page.getByRole("menuitem", { name: "Rename" })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("menuitem", { name: "Rename" })).toBeHidden()
  await expect(target).toBeFocused()

  const box = await target.boundingBox()
  await target.click({ button: "right", position: { x: 48, y: 12 } })
  await expect(page).toHaveURL("/")
  await expect(page.getByRole("menuitem")).toHaveText([
    "Open",
    "Open in background",
    "Rename",
    "Regenerate title",
    "Copy",
    "Export…",
    "Delete…",
  ])
  // The menu reopened while the earlier close's exit layer may still be fading; measure the live menu.
  const menu = await page.locator('[data-component="menu-v2-content"]:not([data-flyout-exit])').boundingBox()
  expect(Math.abs((menu?.x ?? 0) - (box?.x ?? 0) - 48)).toBeLessThan(4)

  await page.getByRole("menuitem", { name: "Rename" }).click()
  const title = page.locator('[data-component="home-session-rename"]')
  await expect(title).toBeFocused()
  await expect(title).toHaveValue(fixture.expected.targetTitle)
  await title.fill("Renamed from Home")

  const renamed = page.waitForRequest(
    (request) =>
      request.method() === "PATCH" && new URL(request.url()).pathname.endsWith(`/session/${fixture.targetID}`),
  )

  await title.press("Enter")
  expect((await renamed).postDataJSON()).toEqual({ title: "Renamed from Home" })
  const renamedRow = row(page, "Renamed from Home")
  await renamedRow.click()
  await expect(page).toHaveURL(new RegExp(`/session/${fixture.targetID}$`))
  await expect(page.locator('[data-slot="titlebar-tabs"] a').filter({ hasText: "Renamed from Home" })).toBeVisible()
  await page.getByRole("button", { name: "Home", exact: true }).click()
  await expect(page).toHaveURL("/")

  await renamedRow.click({ button: "right" })
  const download = page.waitForEvent("download")
  await page.getByRole("menuitem", { name: "Export…" }).click()
  expect((await download).suggestedFilename()).toBe("renamed-from-home.json")

  await renamedRow.click({ button: "right" })
  await page.getByRole("menuitem", { name: "Delete…" }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog).toContainText('Delete session "Renamed from Home"?')
  await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeFocused()

  const removed = await holdRoute(page, (url) => url.pathname.endsWith(`/session/${fixture.targetID}`), {
    method: "DELETE",
  })

  // A double click claims one delete: the dialog stays open, with both buttons disabled, until the server answers.
  await dialog.getByRole("button", { name: "Delete session" }).dblclick()
  await removed.arrived
  await expect(dialog.getByRole("button", { name: "Delete session" })).toBeDisabled()
  await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeDisabled()
  removed.release()
  await expect(dialog).toBeHidden()
  await expect(renamedRow).toBeHidden()
  expect(removed.requests).toHaveLength(1)
})

test("Open in background and a middle click add a Home session's tab without leaving Home, and Open goes to it", async ({
  page,
}) => {
  const background = { id: "ses_home_open_background", title: "Opened in the background" }
  const middle = { id: "ses_home_open_middle", title: "Opened with a middle click" }
  const open = { id: "ses_home_open", title: "Opened from the menu" }
  await mockWorkspace(page, { name: "HomeOpen", sessions: [background, middle, open], seed: { tabs: [] } })
  await page.goto("/")
  const tabs = page.locator('[data-slot="titlebar-tabs"] a')

  await row(page, background.title).click({ button: "right" })
  await page.getByRole("menuitem", { name: "Open in background", exact: true }).click()
  await expect(tabs.filter({ hasText: background.title })).toBeVisible()

  await row(page, middle.title).click({ button: "middle" })
  await expect(tabs.filter({ hasText: middle.title })).toBeVisible()
  await expect(page).toHaveURL("/")

  await row(page, open.title).click({ button: "right" })
  await page.getByRole("menuitem", { name: "Open", exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/session/${open.id}$`))
})

test("a failed session list says so and loads again on Try again, instead of showing the empty state", async ({
  page,
}) => {
  const earlier = { id: "ses_home_failed_load", title: "Listed after retry" }
  await mockWorkspace(page, { name: "HomeLoad", sessions: [earlier], seed: { tabs: [] } })
  const list = /\/api\/session\?/
  await page.route(list, (route) =>
    route.request().method() === "GET"
      ? route.fulfill({
          status: 500,
          json: { message: "Index unavailable" },
          headers: { "access-control-allow-origin": "*" },
        })
      : route.fallback(),
  )
  await page.goto("/")

  const alert = page.getByRole("alert").filter({ hasText: "Couldn't load sessions" })
  await expect(alert).toBeVisible({ timeout: APP_READY_TIMEOUT })
  await expect(page.getByText("Nothing here yet")).toHaveCount(0)
  await expect(page.locator('[data-component="home-session-skeleton"]')).toHaveCount(0)

  await page.unroute(list)
  await alert.getByRole("button", { name: "Try again", exact: true }).click()
  await expect(row(page, earlier.title)).toBeVisible()
  await expect(alert).toHaveCount(0)
})

test("tabbing out of session search closes its results, and tabbing back reopens them", async ({ page }) => {
  const earlier = { id: "ses_home_search_tab", title: "Finished earlier" }
  await mockWorkspace(page, { name: "HomeSearch", sessions: [earlier] })
  await page.goto("/")
  const search = page.getByRole("textbox", { name: /Search sessions/ })
  const panel = page.locator('[data-component="home-session-search-panel"]')
  await expect(row(page, earlier.title)).toBeVisible()

  await search.click()
  await page.keyboard.type("Finished")
  await expect(panel.getByRole("option")).toHaveCount(1)
  await expect(panel.getByRole("option")).toContainText(earlier.title)

  // The clear button is part of the search; the next stop is outside it.
  await page.keyboard.press("Tab")
  await expect(search).not.toBeFocused()
  await expect(panel).toBeVisible()
  await page.keyboard.press("Tab")
  await expect(panel).toHaveCount(0)
  await expect(search).toHaveValue("Finished")

  await page.keyboard.press("Shift+Tab")
  await page.keyboard.press("Shift+Tab")
  await expect(search).toBeFocused()
  await expect(panel.getByRole("option")).toContainText(earlier.title)

  // The results are active descendants, not independent Tab stops before the search input.
  await search.press("Shift+Tab")
  await expect(panel).toHaveCount(0)

  const modifier = await page.evaluate(() => (/Mac/i.test(navigator.platform) ? "Meta" : "Control"))

  await page.keyboard.press(`${modifier}+f`)
  await expect(search).toBeFocused()
  await expect(panel.getByRole("option")).toContainText(earlier.title)
})

test("picking a project from the picker in session search clears the search", async ({ page }) => {
  const earlier = { id: "ses_home_search_scope", title: "Finished earlier" }
  const workspace = await mockWorkspace(page, { name: "HomeScope", sessions: [earlier] })
  await seed(page, { usedProjects: { local: [workspace.projectID] } })
  // Between md and lg the project picker sits inside the search field instead of a projects column.
  await page.setViewportSize({ width: 900, height: 720 })
  await page.goto("/")
  const search = page.getByRole("textbox", { name: /Search sessions/ })
  const panel = page.locator('[data-component="home-session-search-panel"]')
  await expect(row(page, earlier.title)).toBeVisible()

  await search.fill("Finished")
  await expect(panel.getByRole("option")).toContainText(earlier.title)
  await page.getByRole("button", { name: "Projects", exact: true }).click()
  await page
    .getByRole("dialog", { name: "Projects", exact: true })
    .getByRole("button", { name: /HomeScope/ })
    .click()

  // The results panel closes with the picker, so a query left in the field would no longer filter anything.
  await expect(search).toHaveValue("")
  await expect(search).toHaveAttribute("placeholder", "Search sessions in HomeScope")
  await expect(row(page, earlier.title)).toBeVisible()
})

test("Escape cancels an inline rename whose save does not answer", async ({ page }) => {
  const target = { id: "ses_home_rename_hang", title: "Rename me" }
  await mockWorkspace(page, { name: "HomeRename", sessions: [target] })
  const save = await holdRoute(page, /\/api\/session\/ses_home_rename_hang$/, { method: "PATCH" })
  await page.goto("/")
  const session = row(page, target.title)
  await expect(session).toBeVisible()

  await session.click({ button: "right" })
  await page.getByRole("menuitem", { name: "Rename" }).click()
  const title = page.locator('[data-component="home-session-rename"]')
  await expect(title).toBeFocused()
  await title.fill("Never saved")
  await title.press("Enter")
  await save.arrived

  // The input keeps focus while the save is pending, so Escape reaches it.
  await expect(title).toBeFocused()
  await expect(title).toHaveAttribute("aria-busy", "true")
  await page.keyboard.press("Escape")
  await expect(title).toHaveCount(0)
  await expect(session).toBeFocused()
  await expect(session).toContainText(target.title)
  save.release()
})

test("the Home shortcut focuses session search, and the Home button leaves focus alone", async ({ page }) => {
  await mockStressTimeline(page)
  await seed(page, {
    tabs: [fixture.sourceID],
  })
  await page.goto(sessionHref(fixture.sourceID))
  const editor = page.locator('[data-component="composer-editor"]')
  await expect(editor).toBeEditable({ timeout: APP_READY_TIMEOUT })
  await editor.click()

  await page.keyboard.press("ControlOrMeta+b")
  const search = page.getByRole("textbox", { name: /Search sessions/ })
  await expect(search).toBeFocused()
  await page.keyboard.type("jump")
  await expect(page.getByRole("option")).toHaveCount(1)
  await expect(page.getByRole("option")).toContainText(fixture.expected.targetTitle)

  await page.keyboard.press("ControlOrMeta+b")
  await expectPath(page, sessionHref(fixture.sourceID))

  await page.getByRole("button", { name: "Home", exact: true }).click()
  await expect(search).toHaveValue("")
  await expect(search).not.toBeFocused()
})

const entry = (name: string, active: number, id = `proj_${name}`) =>
  project({
    id,
    directory: `C:/OpenCode/${name}`,
    name,
    time: { created: T0, updated: T0, active: T0 + active },
  })

async function homeProjects(
  page: Page,
  projects: unknown[],
  config: Partial<
    Pick<MockServerConfig, "sessions" | "projectActivity" | "provider" | "pageMessages" | "onLocationGet">
  > = {},
) {
  const directory = "C:/OpenCode/home"

  const server = await mockOpenCodeServer(page, {
    directory,
    project: project({ id: "proj_home", directory }),
    projects: () => projects,
    provider: NO_PROVIDER,
    sessions: [],
    pageMessages: () => ({ items: [] }),
    ...config,
  })

  return { server, rows: page.locator('[data-component="home-project-row"] [data-slot="home-row-label"]') }
}

test("Home lists the used server projects by recent activity, hides them, and lists them again once used", async ({
  page,
}) => {
  // `recent` was first resolved under another ID, so one directory has two projects.
  const listed = [entry("unused", 4), entry("recent", 3), entry("older", 2), entry("oldest", 1)]
  listed.push(entry("recent", 0, "proj_recent_before_git"))
  const view = await homeProjects(page, listed)
  await seed(page, { usedProjects: { local: ["proj_recent_before_git", "proj_older", "proj_oldest"] } })
  await page.goto("/")
  await expect(view.rows).toHaveText(["recent", "older", "oldest"])

  // Activity moves a project up and an archived project leaves; a project this client never used stays out.
  const active = { ...listed[3]!, time: { ...listed[3]!.time, active: T0 + 5 } }
  const archived = { ...listed[2]!, time: { ...listed[2]!.time, archived: T0 + 6 } }
  const fresh = entry("fresh", 7)
  listed.splice(0, listed.length, fresh, active, listed[0]!, listed[1]!, listed[4]!)
  await view.server.push(
    [active, archived, fresh].map(
      (data, index): OpenCodeEvent => ({
        id: `evt_home_project_${index}`,
        created: T0 + index,
        type: "project.updated",
        data,
      }),
    ),
  )
  await expect(view.rows).toHaveText(["oldest", "recent"])

  const recent = page.locator('[data-component="home-project-row"]').filter({ hasText: "recent" })
  await recent.locator("..").getByRole("button", { name: "More options", exact: true }).click()
  await page.getByRole("menuitem", { name: "Close", exact: true }).click()
  await expect(view.rows).toHaveText(["oldest"])

  // Closing a project moves it out of the added list, but it remains discoverable in the server inventory.
  await page
    .locator('[data-component="home-project-row"]')
    .filter({ hasText: "oldest" })
    .locator("..")
    .getByRole("button", { name: "New session", exact: true })
    .click()
  await newSessionLocation(page).click()
  const options = page.getByRole("dialog").getByRole("option")
  await expect(options.locator(".command-palette-title")).toHaveText(["oldest", "Other projects", "Add project"])
  await options.filter({ hasText: "Other projects" }).click()
  await expect(options.locator(".command-palette-title")).toHaveText(["fresh", "unused", "recent"])
  await options.filter({ hasText: "C:/OpenCode/recent" }).click()
  await expect(newSessionLocation(page)).toContainText("recent")
  await page.getByRole("button", { name: "Home", exact: true }).click()
  await expect(view.rows).toHaveText(["oldest", "recent"])
})

test("opening a session keeps the project order until a prompt in it makes its project active", async ({ page }) => {
  // A conversation that ran to completion, with its answer unread so that opening it also reports it viewed.
  const beta = {
    id: "ses_home_beta",
    title: "Beta session",
    directory: "C:/OpenCode/beta",
    projectID: "proj_beta",
    time: { created: T0, updated: T0 + 20, idle: T0 + 20 },
  }

  const resolved: string[] = []

  const view = await homeProjects(page, [entry("alpha", 3), entry("beta", 2)], {
    sessions: [beta],
    projectActivity: true,
    provider: provider(),
    pageMessages: () => ({
      items: [
        { id: "msg_home_beta_request", type: "user", text: "Finish the report", time: { created: T0 + 10 } },
        {
          id: "msg_home_beta_answer",
          type: "assistant",
          agent: "build",
          model: { providerID: "opencode", id: "test" },
          content: [{ type: "text", text: "The report is finished." }],
          finish: "stop",
          time: { created: T0 + 11, completed: T0 + 20 },
        },
      ],
    }),
    onLocationGet: (directory) => resolved.push(directory),
  })

  const home = page.getByRole("button", { name: "Home", exact: true })
  await seed(page, { usedProjects: { local: ["proj_alpha", "proj_beta"] } })
  await page.goto("/")
  await expect(view.rows).toHaveText(["alpha", "beta"])

  // Opening the conversation reads it, reports it viewed and resolves its directory for the location-scoped reads.
  // The server records activity for none of that, and neither does the mock.
  const viewed = page.waitForRequest(
    (request) => request.method() === "POST" && new URL(request.url()).pathname === `/api/session/${beta.id}/view`,
  )

  // The last request the app makes for a conversation it opens.
  const refreshed = page.waitForRequest((request) => new URL(request.url()).pathname === "/api/worktree/refresh")

  const editor = page.locator('[data-component="composer-editor"]')

  await row(page, beta.title).click()
  await viewed
  await refreshed
  await expect(page.locator('[data-timeline-row="UserMessage"]')).toBeVisible({ timeout: APP_READY_TIMEOUT })
  await expect(editor).toBeEditable({ timeout: APP_READY_TIMEOUT })
  expect(resolved).toContain("C:/OpenCode/beta")
  await home.click()
  await expect(page).toHaveURL("/")
  await expect(view.rows).toHaveText(["alpha", "beta"])

  // A new prompt in the conversation is.
  await row(page, beta.title).click()
  await expect(editor).toBeEditable({ timeout: APP_READY_TIMEOUT })

  const prompted = page.waitForRequest(
    (request) => request.method() === "POST" && new URL(request.url()).pathname === `/api/session/${beta.id}/prompt`,
  )

  await editor.fill("Continue")
  await editor.press("Enter")
  await prompted
  await home.click()
  await expect(page).toHaveURL("/")
  await expect(view.rows).toHaveText(["beta", "alpha"])
})

test("Home migrates the directories an older build listed to the server's current projects", async ({ page }) => {
  const view = await homeProjects(page, [
    entry("api", 3),
    entry("web", 2),
    entry("api", 1, "proj_api_before_remote"),
    entry("docs", 0),
  ])

  await seed(page, {
    legacyProjects: {
      local: [
        { worktree: "C:/OpenCode/api", expanded: true },
        { worktree: "C:/OpenCode/web/packages/app" },
        { worktree: "C:/OpenCode/gone" },
      ],
    },
  })
  await page.goto("/")
  await expect(view.rows).toHaveText(["api", "web"])
  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("opencode.global.dat:server") ?? "{}")))
    .toMatchObject({ usedProjectIDs: { local: ["proj_api", "proj_web"] }, projects: {} })
})

test("selecting a Home project lists its worktrees once, however often the project updates", async ({ page }) => {
  const listed = [entry("alpha", 2), entry("beta", 1)]
  const view = await homeProjects(page, listed)
  await seed(page, { usedProjects: { local: ["proj_alpha", "proj_beta"] } })
  const lists: string[] = []
  page.on("request", (request) => {
    const url = new URL(request.url())

    if (request.method() === "GET" && url.pathname === "/api/worktree") lists.push(url.searchParams.get("projectID")!)
  })
  await page.goto("/")
  await expect(view.rows).toHaveText(["alpha", "beta"])
  const alpha = page.locator('[data-component="home-project-row"]').filter({ hasText: "alpha" })

  const refreshed = page.waitForRequest(
    (request) => request.method() === "POST" && new URL(request.url()).pathname === "/api/worktree/refresh",
  )

  await alpha.click()
  await expect(alpha).toHaveAttribute("data-selected", "")
  await refreshed

  // Each update replaces the selected project's object in the store.
  const renamed: OpenCodeEvent = {
    id: "evt_home_worktrees",
    created: T0,
    type: "project.updated",
    data: { ...listed[0]!, name: "alpha renamed" },
  }

  await view.server.push([renamed])
  await expect(view.rows).toHaveText(["alpha renamed", "beta"])

  const beta = page.waitForRequest((request) => new URL(request.url()).searchParams.get("projectID") === "proj_beta")
  await page.locator('[data-component="home-project-row"]').filter({ hasText: "beta" }).click()
  await beta
  expect(lists).toEqual(["proj_alpha", "proj_beta"])
})

test("Home keeps a restored remote selection while the desktop server list loads", async ({ page }) => {
  const local = session({ id: "ses_home_local", directory: "/repo", title: "Local session" })
  const remote = session({ id: "ses_home_remote", directory: "/remote/project", title: "Remote session" })
  const selection = { server: REMOTE_SERVER, directory: "/remote/project" }

  await mockServers(page, {
    [SERVER]: {
      directory: "/repo",
      project: project({ id: "proj_local", directory: "/repo" }),
      provider: NO_PROVIDER,
      sessions: [local],
      pageMessages: () => ({ items: [] }),
    },
    [REMOTE_SERVER]: {
      directory: selection.directory,
      project: project({ id: "proj_remote", directory: selection.directory, name: "remote-project" }),
      provider: NO_PROVIDER,
      sessions: [remote],
      pageMessages: () => ({ items: [] }),
    },
  })
  await seed(page, {
    servers: [{ url: REMOTE_SERVER, name: "Remote" }],
    usedProjects: { [REMOTE_SERVER]: ["proj_remote"] },
    settings: { appearance: { conversationSidebar: false } },
    storage: { "opencode.global.dat:layout": { home: { selection } } },
  })
  // Desktop storage is asynchronous; the stored servers load after the layout here.
  await page.goto(
    `/e2e/utils/settings-wsl.html?${new URLSearchParams({ server: SERVER, mode: "stopped", storage: "async", hold: "^server$", path: "/" })}`,
  )

  // Until the held storage loads, startup shows the brand splash rather than a blank window, and the app mounts
  // only once the server list is known.
  await expect(page.locator('[data-component="brand-splash"]')).toBeVisible()
  await expect(row(page, local.title)).toHaveCount(0)
  await page.getByRole("button", { name: "Load held storage", exact: true }).click()
  await expect(page.locator('[data-component="brand-splash"]')).toHaveCount(0, { timeout: 30_000 })

  // The app mounts with the restored remote selection, without first routing through this computer's projects.
  await expect(row(page, remote.title)).toBeVisible()
  await expect(
    page.locator('[data-component="home-project-row"]').filter({ hasText: "remote-project" }),
  ).toHaveAttribute("data-selected", "")
  await expect(row(page, local.title)).toHaveCount(0)
  expect(
    await page.evaluate(() => JSON.parse(localStorage.getItem("opencode.global.dat:layout") ?? "{}").home.selection),
  ).toEqual(selection)
})

test("Home shows loaded sessions before the location request resolves", async ({ page }) => {
  const location = await holdRoute(page, (url) => url.pathname === "/api/location")
  await openHome(page)
  await expectAppVisible(row(page, fixture.expected.sourceTitle))
  location.release()
})

test("Home and the directory picker load without newer browser APIs", async ({ page }) => {
  await page.addInitScript(() => {
    // Safari 16.6 has none of these APIs. Remove them before the web entry runs.
    // SAFETY: `Partial` only makes the static method optional so `delete` type-checks; the target is the real global.
    delete (Map as Partial<typeof Map>).groupBy
    // SAFETY: as above, for the real global `Promise`.
    delete (Promise as Partial<typeof Promise>).withResolvers
    // SAFETY: as above, for the real global `Promise`.
    delete (Promise as Partial<typeof Promise>).try
  })
  await openHome(page, { fileList: () => [] })
  const target = row(page, fixture.expected.targetTitle)
  await expect(target).toBeVisible()

  await page.getByRole("button", { name: "Add project", exact: true }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByRole("button", { name: "Select folder", exact: true })).toBeEnabled()
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(target).toBeVisible()
})

test("adding a project to a signed-out server re-pairs it, then continues at the paired address", async ({ page }) => {
  // The saved address rejects the new token, so saving moves the server to the link's address.
  const paired = "http://127.0.0.1:4098"
  await mockRemoteServer(page, { name: "Remote", password: "old-password" })
  await mockOpenCodeServer(page, {
    server: paired,
    directory: "/remote/paired",
    project: project({ id: "proj_paired", directory: "/remote/paired" }),
    provider: NO_PROVIDER,
    sessions: [],
    pageMessages: () => ({ items: [] }),
    fileList: () => [],
    password: "session-token",
    pairing: { code: "one-time-code", token: "session-token" },
  })
  await openHome(page, { fileList: () => [] })
  const remote = page.locator("[data-home-row]").filter({ hasText: "Remote" })
  await expect(page.getByRole("button", { name: "Authenticate", exact: true })).toBeVisible()

  await remote.getByRole("button", { name: "Add project", exact: true }).click()
  const editor = page.getByRole("dialog", { name: "Edit server" })
  await editor.getByLabel("Pairing link", { exact: true }).fill(`${paired}/auth/connect/one-time-code`)
  await editor.getByRole("button", { name: "Save", exact: true }).click()

  // The folder picker reads the paired address; the removed one would reject the request.
  const picker = page.getByRole("dialog").filter({ has: page.getByRole("button", { name: "Select folder" }) })
  await expect(picker.getByRole("button", { name: "Select folder", exact: true })).toBeEnabled()
  await expect(picker.getByText("Unable to read this folder")).toHaveCount(0)
})

test("a server whose saved password changes works with the new password", async ({ page }) => {
  const accepted = { password: "old-password" }
  await mockOpenCodeServer(page, {
    server: REMOTE_SERVER,
    directory: "/remote/project",
    project: project({ id: "proj_remote", directory: "/remote/project" }),
    provider: NO_PROVIDER,
    sessions: [],
    pageMessages: () => ({ items: [] }),
    fileList: () => [],
    password: () => accepted.password,
  })
  // Saved with the password the server accepts until the test changes it.
  await seed(page, {
    storage: {
      "opencode.global.dat:server": {
        list: [{ type: "http", displayName: "Remote", http: { url: REMOTE_SERVER, password: "old-password" } }],
      },
    },
  })
  await openHome(page, { fileList: () => [] })
  const remote = page.locator("[data-home-row]").filter({ hasText: "Remote" })
  const picker = page.getByRole("dialog").filter({ has: page.getByRole("button", { name: "Select folder" }) })

  // Use the server once, so its controller exists with the old password.
  await remote.getByRole("button", { name: "Add project", exact: true }).click()
  await expect(picker.getByRole("button", { name: "Select folder", exact: true })).toBeEnabled()
  await picker.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(picker).toHaveCount(0)

  await remote.getByRole("button", { name: "More options", exact: true }).click()
  await page.getByRole("menuitem", { name: "Edit", exact: true }).click()
  const editor = page.getByRole("dialog", { name: "Edit server" })
  await editor.getByPlaceholder("password").fill("new-password")
  // The server now rejects the old password, as after `opencode service set password`.
  accepted.password = "new-password"
  await editor.getByRole("button", { name: "Save", exact: true }).click()
  await expect(editor).toHaveCount(0)

  // The picker reads the folder through the server's controller, which must use the saved password now.
  await remote.getByRole("button", { name: "Add project", exact: true }).click()
  await expect(picker.getByRole("button", { name: "Select folder", exact: true })).toBeEnabled()
  await expect(picker.getByText("Unable to read this folder")).toHaveCount(0)
})

const recovery = "C:/OpenCode/Worktrees/project-menu-recovery"

const worktree =
  "C:/OpenCode/Worktrees/project-42/long-folder-name-for-checking-wrapped-worktree-paths/another-long-folder-name"

for (const state of [
  { name: "local", directory: fixture.directory },
  { name: "worktree", directory: worktree, worktree: "another-long-folder-name" },
  { name: "unopened worktree", directory: recovery, worktree: "project-menu-recovery", recovery: "unopened" },
]) {
  test(`the session location card opens settings and Home for a ${state.name} project`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    const workspace = state.directory !== fixture.directory
    const messages = Promise.withResolvers<void>()
    await mockStressTimeline(page, {
      directory: state.directory,
      // An image icon keeps the avatar initial out of the menu item text.
      project: {
        ...fixture.project,
        sandboxes: workspace ? [state.directory] : [],
        icon: {
          url: `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"/>')}`,
        },
      },
      sessions: fixture.sessions.map((item) => ({ ...item, directory: state.directory })),
      beforeMessagesResponse: (input) =>
        state.recovery && input.sessionID === fixture.targetID ? messages.promise : Promise.resolve(),
    })

    // An unopened project has no stored tabs.
    if (state.recovery !== "unopened") await seed(page, { tabs: [fixture.sourceID, fixture.targetID] })
    const name = fixture.project.name
    await page.goto(sessionHref(fixture.targetID))

    const header = page.locator("[data-session-title]")
    const trigger = header.locator('[data-slot="session-location-trigger"]')
    const menu = page.locator('[data-slot="session-location-card"]')
    const projectItem = menu.getByRole("menuitem", { name, exact: true })
    const settings = page.getByTestId("settings-screen")
    await expect(header.getByRole("heading")).toHaveText(fixture.expected.targetTitle)

    for (const loaded of state.recovery ? [false, true] : [true]) {
      if (state.recovery && loaded) {
        messages.resolve()
        await expect(header.getByRole("button", { name: "Session details", exact: true })).toBeVisible()
      }

      await expect(trigger.locator('[data-slot="session-location-project"]')).toHaveText(name)
      await expect(trigger.locator('[data-slot="session-location-worktree"]')).toHaveText(
        state.worktree ? [state.worktree] : [],
      )
      await trigger.click()
      await expect(menu.locator('[data-slot="session-location-path"]')).toHaveText(state.directory)
      await page.keyboard.press("Escape")
      await expect(menu).toBeHidden()
      await expect(trigger).toBeFocused()
      await trigger.press("ArrowDown")
      await expect(projectItem).toBeFocused()
      await menu.getByRole("menuitem", { name: "Edit project", exact: true }).press("Enter")
      await expect(settings.getByRole("textbox", { name: "Project name", exact: true })).toHaveValue(name)
      await settings.getByRole("button", { name: "Back to projects", exact: true }).click()
      await settings.getByRole("button", { name: "Back to app", exact: true }).click()
      await expect(settings).toBeHidden()
    }

    await trigger.click()
    await projectItem.click()
    await expect(page).toHaveURL(new URL("/", page.url()).href)
    const project = page.locator('[data-component="home-project-row"]').filter({ hasText: name })
    await expect(project).toHaveAttribute("data-selected", "")
    await expect(
      page.locator(`[data-component="home-session-row-container"][data-session-id="${fixture.targetID}"]`),
    ).toBeVisible()
  })
}
