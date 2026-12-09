import type { Page } from "@playwright/test"
import type { Context } from "@opencode/plugin/gui"
import type { Entry } from "@opencode/plugin/gui/host"
import { expect, sourceURL, test } from "../../lab/playwright/test"

const source = (path: string) => sourceURL(new URL(path, import.meta.url))

const modules = {
  fixture: source("./plugin-host.fixture.tsx"),
  builtins: source("../../gui-plugins/src/renderer.ts"),
  fileRenderer: source("../../gui-plugins/src/file/renderer.tsx"),
}

/** The built-ins that opt into drafts: the file browser and Review, in strip order. */
const DRAFT_TABS = ["file:open", "review:changes"]

const region = (page: Page) => page.getByTestId("draft-region")

/** The tab keys of the draft's strip, in order. */
const strip = (page: Page) =>
  region(page)
    .locator("[data-pane-tab]")
    .evaluateAll((tabs) => tabs.map((tab) => tab.getAttribute("data-pane-tab")))

const unmountAll = (page: Page) =>
  page.evaluate(async (modules) => (await import(modules.fixture)).unmountMounted(), modules)

/** Mounts the draft's region over the real built-ins a case names. */
const mount = (page: Page, ids: readonly string[], session: { id?: string } = {}) =>
  page.evaluate(
    async ({ modules, ids, session }) => {
      const fixture = await import(modules.fixture)
      const builtins: readonly Entry[] = (await import(modules.builtins)).builtins

      fixture.mountDraftRegion({
        definitions: builtins.filter((definition) => ids.includes(definition.id)),
        session: fixture.draftContext(session),
      })
    },
    { modules, ids, session },
  )

/** Opens the draft's region with its toggle, as the user does. */
const open = async (page: Page) => {
  const toggle = region(page).locator('[data-slot="session-review-toggle"] button')

  await expect(toggle).toHaveAttribute("aria-expanded", "false")
  await toggle.click()
  await expect(toggle).toHaveAttribute("aria-expanded", "true")
}

/** The scope picker of the Review panel showing in the draft's region. */
const picker = (page: Page) => region(page).locator("#review-panel [data-component='select-v2']")

test.beforeEach(async ({ mount: mountPage }) => {
  // Any page loads the app; the fixture mounts the real host beside it.
  await mountPage("ui-line-comment--editor")
})

test("a draft lists the built-in panels that opt in, Files and Review, and no other", async ({ page }) => {
  const listed = await page.evaluate(async (modules) => {
    const fixture = await import(modules.fixture)
    const builtins: readonly Entry[] = (await import(modules.builtins)).builtins

    // The window this host serves has no OS, so OS-specific built-ins are left out as the app leaves them out.
    const definitions = builtins.filter((definition) => !definition.os)
    const host = fixture.mountDraftRegion({ definitions })

    await fixture.until(() => definitions.every((definition) => host.status(definition.id) === "active"))
    host.toggle()
    await fixture.until(() => host.tabs().length > 0)

    const listed = {
      inactive: definitions.flatMap((definition) => (host.status(definition.id) !== "active" ? [definition.id] : [])),
      tabs: host.tabs(),
    }

    host.unmount()

    return listed
  }, modules)

  expect(listed.inactive).toEqual([])
  expect(listed.tabs).toEqual(DRAFT_TABS)
})

test("a panel that does not opt in is neither listed nor rendered on a draft", async ({ page }) => {
  const shown = await page.evaluate(async (modules) => {
    const { mountDraftRegion, Panel, text, until } = await import(modules.fixture)

    const records: string[] = []

    const panel = (id: string, opted: boolean) => ({
      id: "main",
      region: "side",
      newSession: opted || undefined,
      list: () => {
        records.push(`${id} list`)

        return [{ id: "notes", title: id, pinned: true }]
      },
      render: () => {
        records.push(`${id} render`)

        return text(id)
      },
    })

    const plugin = (id: string, opted: boolean) => ({
      id,
      windowEntry: async () => ({ default: (ctx: Context) => ctx.add(Panel, panel(id, opted)) }),
    })

    const host = mountDraftRegion({ definitions: [plugin("kept", true), plugin("plain", false)] })
    await until(() => host.status("kept") === "active" && host.status("plain") === "active")
    host.toggle()
    await until(() => host.tabs().includes("kept:notes") && records.includes("kept render"))

    const shown = { tabs: host.tabs(), plain: records.filter((record) => record.startsWith("plain")) }
    host.unmount()

    return shown
  }, modules)

  expect(shown.tabs).toEqual(["kept:notes"])
  expect(shown.plain).toEqual([])
})

test("Files on a draft lists the draft's directory, and a file opens in a tab of the draft's strip", async ({
  page,
}) => {
  await mount(page, ["file", "review"])
  await open(page)

  // The browser names the draft's project, and its tree lists the directory's files.
  await expect(region(page).getByText("Draft project").first()).toBeVisible()
  const readme = page.getByText("README.md", { exact: true })
  await expect(readme).toBeVisible()

  await readme.click()

  // The file takes the browser's place as the strip's preview, as it does in a session.
  await expect.poll(() => strip(page)).toEqual([expect.stringMatching(/^file:(?!open$).+/), "review:changes"])

  await unmountAll(page)
})

/** The scopes the Review panel's picker offers, opened from the keyboard. */
const scopes = async (page: Page) => {
  await expect(picker(page)).toHaveText("Git changes")
  await picker(page).focus()
  await page.keyboard.press("ArrowDown")

  const items = page.locator("[data-slot='menu-v2-item-content']")
  await expect(items.first()).toBeVisible()
  const labels = await items.allTextContents()
  await page.keyboard.press("Escape")

  return labels
}

test("Review on a draft offers its Git and Branch scopes and no last-turn scope; a session offers all three", async ({
  page,
}) => {
  await mount(page, ["file", "review"])
  await open(page)
  await region(page).locator('[data-pane-tab="review:changes"]').click()

  await expect(scopes(page)).resolves.toEqual(["Git changes", "Branch changes"])

  await unmountAll(page)

  await mount(page, ["file", "review"], { id: "ses_1" })
  await open(page)

  await expect(scopes(page)).resolves.toEqual(["Git changes", "Branch changes", "Last turn changes"])

  await unmountAll(page)
})

test("the file browser is listed for a draft, and not for a session whose strip stores no file tab", async ({
  page,
}) => {
  const listed = await page.evaluate(async (modules) => {
    const [{ mountRegionEntries, draftContext, draftScreen, until }, file] = await Promise.all([
      import(modules.fixture),
      import(modules.fileRenderer),
    ])

    const definitions = [{ ...file.default, id: "file", windowEntry: () => Promise.resolve(file) }]

    const entries = async (session: { id?: string }) => {
      const host = mountRegionEntries({
        definitions,
        session: draftContext(session),
        screen: draftScreen({ calls: [] }),
      })

      await until(() => host.status("file") === "active")
      const keys = host.entries()
      host.unmount()

      return keys
    }

    return { draft: await entries({}), session: await entries({ id: "ses_1" }) }
  }, modules)

  expect(listed.draft).toEqual(["file:open"])
  expect(listed.session).toEqual([])
})

test("the state of a draft's region does not survive a remount", async ({ page }) => {
  const mountNotes = () =>
    page.evaluate(async (modules) => {
      const { mountDraftRegion, Panel, text } = await import(modules.fixture)

      const definitions = [
        {
          id: "notes",
          windowEntry: async () => ({
            default: (ctx: Context) =>
              ctx.add(Panel, {
                id: "main",
                region: "side",
                newSession: true,
                list: () => [{ id: "notes", title: "Notes", pinned: true }],
                render: () => text("Notes"),
              }),
          }),
        },
      ]

      mountDraftRegion({ definitions })
    }, modules)

  await mountNotes()
  await open(page)
  await expect.poll(() => strip(page)).toEqual(["notes:notes"])

  // The draft screen unmounts and mounts again, as after a route change: its region starts over.
  await unmountAll(page)
  await mountNotes()

  const toggle = region(page).locator('[data-slot="session-review-toggle"] button')
  await expect(toggle).toHaveAttribute("aria-expanded", "false")
  await expect(region(page).locator("[data-pane-tab]")).toHaveCount(0)

  await unmountAll(page)
})
