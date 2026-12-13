import type { Context, PageProps } from "@opencode/plugin/gui"
import { expect, sourceURL, test } from "../../lab/playwright/test"

const source = (path: string) => sourceURL(new URL(path, import.meta.url))

const modules = {
  fixture: source("./plugin-host.fixture.tsx"),
}

test.beforeEach(async ({ mount }) => {
  // Any page loads the app; the fixture mounts the real host beside it.
  await mount("ui-line-comment--editor")
})

test("workspace menus open real pages independently and withdraw a disabled plugin", async ({ page }) => {
  await page.evaluate(async (modules) => {
    const { mountWorkspacePages } = await import(modules.fixture)
    mountWorkspacePages()
  }, modules)

  const left = page.getByTestId("left-menu")
  const right = page.getByTestId("right-menu")
  const menu = page.getByRole("menu")
  await left.getByRole("button", { name: "Extensions" }).click()
  await expect(menu.getByRole("menuitem", { name: "Reports" })).toBeVisible()
  await expect(menu.getByRole("menuitem", { name: "Ordinary action" })).toHaveCount(0)
  await menu.getByRole("menuitem", { name: "Reports" }).click()
  await expect(page.getByTestId("left-key")).toHaveText("page/%40fixture%2Fpages/a%20b")
  await expect(page.getByTestId("left-page").getByRole("button", { name: "Close reports" })).toBeVisible()

  await right.getByRole("button", { name: "Extensions" }).click()
  await menu.getByRole("menuitem", { name: "Reports" }).click()
  await expect(page.getByTestId("right-key")).toHaveText("page/%40fixture%2Fpages/a%20b")
  await page.getByTestId("left-page").getByRole("button", { name: "Close reports" }).click()
  await expect(page.getByTestId("left-page").getByRole("button")).toHaveCount(0)
  await expect(page.getByTestId("right-page").getByRole("button", { name: "Close reports" })).toBeVisible()

  await page.getByRole("button", { name: "Disable plugin" }).click()
  await expect(page.getByTestId("right-page").getByRole("button")).toHaveCount(0)
  await right.getByRole("button", { name: "Extensions" }).click()
  await expect(menu.getByRole("menuitem", { name: "Reports" })).toHaveCount(0)
})

test("page visibility controls both menus and the project summary", async ({ page }) => {
  await page.evaluate(async (modules) => {
    const { mountWorkspacePages } = await import(modules.fixture)
    mountWorkspacePages()
  }, modules)

  const settings = page.getByTestId("page-settings")
  const project = page.getByTestId("project-page-settings")
  const toggle = settings.getByRole("switch", { name: "Reports" })
  await expect(toggle).toBeChecked()
  await expect(project).toContainText("Reports")
  await toggle.focus()
  await page.keyboard.press("Space")
  await expect(toggle).not.toBeChecked()
  await expect(project).not.toContainText("Reports")

  for (const side of ["left-menu", "right-menu"]) {
    await page.getByTestId(side).getByRole("button", { name: "Extensions" }).click()
    await expect(page.getByRole("menu").getByRole("menuitem", { name: "Reports" })).toHaveCount(0)
    await page.keyboard.press("Escape")
  }

  await toggle.focus()
  await page.keyboard.press("Space")
  await expect(project).toContainText("Reports")
  await page.getByTestId("left-menu").getByRole("button", { name: "Extensions" }).click()
  await expect(page.getByRole("menu").getByRole("menuitem", { name: "Reports" })).toBeVisible()
})

// A pill on a `page` item opens that plugin's page at an encoded route, and shows pressed while the page is open.
test("a page opens at its encoded route, and its pill shows pressed while it is open", async ({ page }) => {
  const opened = await page.evaluate(async (modules) => {
    const { mountPluginPages, Page, TitlebarItem, until } = await import(modules.fixture)
    const text = (value: string) => Object.assign(document.createElement("p"), { textContent: value })

    const host = mountPluginPages({
      definitions: [
        {
          id: "@acme/stats:main",
          windowEntry: async () => ({
            default: (ctx: Context) => {
              ctx.add(Page, { id: "a b", title: "Stats", render: () => text("Stats body") })
              ctx.add(TitlebarItem, { id: "stats", label: "Stats", page: "a b" })
            },
          }),
        },
      ],
    })

    await host.press("Stats")
    await until(() => host.page() === "Stats body")

    const result = { route: host.route(), pills: host.pills() }

    host.unmount()

    return result
  }, modules)

  expect(opened).toEqual({
    route: "/plugin/%40acme%2Fstats%3Amain/a%20b",
    pills: [{ label: "Stats", pressed: "true" }],
  })
})

// The conversation rail's icon button is the same pill: it shows pressed while its page is open, and returns on a second click.
test("a rail pill shows pressed while its page is open, and is no longer pressed after the second click", async ({
  page,
}) => {
  const result = await page.evaluate(async (modules) => {
    const { mountPluginPages, Page, TitlebarItem, until } = await import(modules.fixture)
    const text = (value: string) => Object.assign(document.createElement("p"), { textContent: value })

    const host = mountPluginPages({
      rail: true,
      definitions: [
        {
          id: "acme",
          windowEntry: async () => ({
            default: (ctx: Context) => {
              ctx.add(Page, { id: "stats", title: "Stats", render: () => text("Stats body") })
              ctx.add(TitlebarItem, { id: "stats", label: "Stats", page: "stats" })
            },
          }),
        },
      ],
    })

    const draft = await host.openDraft()

    await host.press("Stats")
    await until(() => host.page() === "Stats body")

    const opened = host.pills()

    await host.press("Stats")
    await until(() => host.route() === draft)

    const returned = host.pills()

    host.unmount()

    return { opened, returned }
  }, modules)

  expect(result).toEqual({
    opened: [{ label: "Stats", pressed: "true" }],
    returned: [{ label: "Stats", pressed: "false" }],
  })
})

// The second click on a pressed pill returns to the route the page opened from, which is a draft tab here.
test("the pressed pill returns to the route it opened from and is no longer pressed", async ({ page }) => {
  const returned = await page.evaluate(async (modules) => {
    const { mountPluginPages, Page, TitlebarItem, until } = await import(modules.fixture)
    const text = (value: string) => Object.assign(document.createElement("p"), { textContent: value })

    const host = mountPluginPages({
      definitions: [
        {
          id: "acme",
          windowEntry: async () => ({
            default: (ctx: Context) => {
              ctx.add(Page, { id: "stats", title: "Stats", render: () => text("Stats body") })
              ctx.add(TitlebarItem, { id: "stats", label: "Stats", page: "stats" })
            },
          }),
        },
      ],
    })

    const draft = await host.openDraft()

    await host.press("Stats")
    await until(() => host.page() === "Stats body")
    await host.press("Stats")
    await until(() => host.route() === draft)

    const result = { draft, route: host.route(), page: host.page(), pills: host.pills() }

    host.unmount()

    return result
  }, modules)

  expect(returned.draft).toMatch(/^\/new-session\?draftId=/)
  expect(returned.route).toBe(returned.draft)
  expect({ page: returned.page, pills: returned.pills }).toEqual({
    page: undefined,
    pills: [{ label: "Stats", pressed: "false" }],
  })
})

// `props.close()` from the page's own control returns the same way as the second click.
test("the page's close control returns to the route it opened from", async ({ page }) => {
  const closed = await page.evaluate(async (modules) => {
    const { mountPluginPages, Page, TitlebarItem, until } = await import(modules.fixture)

    const host = mountPluginPages({
      definitions: [
        {
          id: "acme",
          windowEntry: async () => ({
            default: (ctx: Context) => {
              ctx.add(Page, {
                id: "stats",
                title: "Stats",
                render: (props: PageProps) =>
                  Object.assign(document.createElement("button"), {
                    textContent: "Close page",
                    onclick: () => props.close(),
                  }),
              })
              ctx.add(TitlebarItem, { id: "stats", label: "Stats", page: "stats" })
            },
          }),
        },
      ],
    })

    const draft = await host.openDraft()

    await host.press("Stats")
    await until(() => host.page() === "Close page")
    await host.press("Close page")
    await until(() => host.route() === draft)

    const result = { draft, route: host.route(), pills: host.pills(), page: host.page() }

    host.unmount()

    return result
  }, modules)

  expect(closed.route).toBe(closed.draft)
  expect({ pills: closed.pills, page: closed.page }).toEqual({
    pills: [{ label: "Stats", pressed: "false" }],
    page: undefined,
  })
})

// `page` wins over `run`: the item with both opens the page, and its `run` is never called.
test("a pill with both page and run opens the page and never runs", async ({ page }) => {
  const result = await page.evaluate(async (modules) => {
    const { mountPluginPages, Page, TitlebarItem, until } = await import(modules.fixture)
    const text = (value: string) => Object.assign(document.createElement("p"), { textContent: value })
    const runs: string[] = []

    const host = mountPluginPages({
      definitions: [
        {
          id: "acme",
          windowEntry: async () => ({
            default: (ctx: Context) => {
              ctx.add(Page, { id: "stats", title: "Stats", render: () => text("Stats body") })
              ctx.add(TitlebarItem, {
                id: "stats",
                label: "Stats",
                page: "stats",
                run: () => {
                  runs.push("run")
                },
              })
            },
          }),
        },
      ],
    })

    await host.press("Stats")
    await until(() => host.page() === "Stats body")

    const outcome = { runs, route: host.route() }

    host.unmount()

    return outcome
  }, modules)

  expect(result).toEqual({ runs: [], route: "/plugin/acme/stats" })
})

// A pill resolves its page against its own plugin: an id the plugin has no page for, or a page only another plugin
// has, has no action. A pill of the other plugin that does name its own page still opens it, to show the clicks work.
test("a pill opens only its own plugin's page, and has no action for a page it does not have", async ({ page }) => {
  const result = await page.evaluate(async (modules) => {
    const { mountPluginPages, Page, TitlebarItem, until } = await import(modules.fixture)
    const text = (value: string) => Object.assign(document.createElement("p"), { textContent: value })

    const host = mountPluginPages({
      definitions: [
        {
          id: "acme",
          windowEntry: async () => ({
            default: (ctx: Context) => {
              ctx.add(TitlebarItem, { id: "missing", label: "Missing", page: "nowhere" })
              ctx.add(TitlebarItem, { id: "foreign", label: "Foreign", page: "shared" })
            },
          }),
        },
        {
          id: "other",
          windowEntry: async () => ({
            default: (ctx: Context) => {
              ctx.add(Page, { id: "shared", title: "Shared", render: () => text("Other body") })
              ctx.add(TitlebarItem, { id: "own", label: "Own", page: "shared" })
            },
          }),
        },
      ],
    })

    await until(() => host.pills().length === 3)
    await host.press("Missing")
    await host.press("Foreign")

    const ignored = { route: host.route(), pills: host.pills() }

    await host.press("Own")
    await until(() => host.page() === "Other body")

    const opened = { route: host.route(), pills: host.pills() }

    host.unmount()

    return { ignored, opened }
  }, modules)

  expect(result).toEqual({
    ignored: {
      route: "/",
      pills: [
        { label: "Missing", pressed: "false" },
        { label: "Foreign", pressed: "false" },
        { label: "Own", pressed: "false" },
      ],
    },
    opened: {
      route: "/plugin/other/shared",
      pills: [
        { label: "Missing", pressed: "false" },
        { label: "Foreign", pressed: "false" },
        { label: "Own", pressed: "true" },
      ],
    },
  })
})

// A page that throws renders nothing and records the error; the plugin stays active, so the other plugin's pill and
// page still work.
test("a page that throws renders nothing and records the error; the other pills and pages stay", async ({ page }) => {
  const result = await page.evaluate(async (modules) => {
    const { mountPluginPages, Page, TitlebarItem, until } = await import(modules.fixture)
    const text = (value: string) => Object.assign(document.createElement("p"), { textContent: value })

    const host = mountPluginPages({
      definitions: [
        {
          id: "broken",
          windowEntry: async () => ({
            default: (ctx: Context) => {
              ctx.add(Page, {
                id: "boom",
                title: "Boom",
                render: () => {
                  throw new Error("broken page")
                },
              })
              ctx.add(TitlebarItem, { id: "boom", label: "Boom", page: "boom" })
            },
          }),
        },
        {
          id: "fine",
          windowEntry: async () => ({
            default: (ctx: Context) => {
              ctx.add(Page, { id: "ok", title: "Ok", render: () => text("Fine body") })
              ctx.add(TitlebarItem, { id: "ok", label: "Fine", page: "ok" })
            },
          }),
        },
      ],
    })

    await until(() => host.pills().length === 2)
    await host.press("Boom")
    await until(() => host.failure("broken") !== undefined)

    const failure = host.failure("broken")

    const broken = {
      route: host.route(),
      page: host.page(),
      failure: { phase: failure?.phase, named: !!failure?.error.includes("broken page") },
    }

    await host.press("Fine")
    await until(() => host.page() === "Fine body")

    const after = { route: host.route(), pills: host.pills() }

    host.unmount()

    return { broken, after }
  }, modules)

  expect(result).toEqual({
    broken: {
      route: "/plugin/broken/boom",
      page: "",
      failure: { phase: "render", named: true },
    },
    after: {
      route: "/plugin/fine/ok",
      pills: [
        { label: "Boom", pressed: "false" },
        { label: "Fine", pressed: "true" },
      ],
    },
  })
})

// The unavailable state shows for a route to no page, and for a page whose plugin was disabled while it was open.
// Back leaves it either way.
test("a page that is not available shows that state, and Back leaves it", async ({ page }) => {
  const result = await page.evaluate(async (modules) => {
    const { mountPluginPages, Page, TitlebarItem, until } = await import(modules.fixture)
    const text = (value: string) => Object.assign(document.createElement("p"), { textContent: value })
    const unavailable = () => host.page()?.includes("This page is not available") === true

    const host = mountPluginPages({
      definitions: [
        {
          id: "stats",
          windowEntry: async () => ({
            default: (ctx: Context) => {
              ctx.add(Page, { id: "one", title: "One", render: () => text("One body") })
              ctx.add(TitlebarItem, { id: "one", label: "One", page: "one" })
            },
          }),
        },
      ],
    })

    await until(() => host.pills().length === 1)
    await host.go("/plugin/nobody/nothing")
    await until(unavailable)

    const unknown = { route: host.route(), page: host.page() }

    await host.press("Back")
    await until(() => host.route() === "/")
    await host.press("One")
    await until(() => host.page() === "One body")

    host.disable(["stats"])
    await until(unavailable)

    const disabled = { route: host.route(), page: host.page() }

    await host.press("Back")
    await until(() => host.route() === "/")

    host.unmount()

    return { unknown, disabled, back: host.route() }
  }, modules)

  expect(result).toEqual({
    unknown: { route: "/plugin/nobody/nothing", page: "This page is not availableBack" },
    disabled: { route: "/plugin/stats/one", page: "This page is not availableBack" },
    back: "/",
  })
})
