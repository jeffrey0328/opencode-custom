import type { Context } from "@opencode/plugin/gui"
import { expect, sourceURL, test } from "../../lab/playwright/test"

const source = (path: string) => sourceURL(new URL(path, import.meta.url))

const modules = {
  fixture: source("./plugin-host.fixture.tsx"),
}

test.beforeEach(async ({ mount }) => {
  // Any page loads the app; the fixture mounts the real host beside it.
  await mount("ui-line-comment--editor")
})

// The conversation rail has no room for a label: each pill is an icon button named by its label, and a click runs it.
test("a pill in the conversation rail is named by its label, and a click runs it", async ({ page }) => {
  const result = await page.evaluate(async (modules) => {
    const { mountTitlebarItems, TitlebarItem, until } = await import(modules.fixture)
    const runs: string[] = []

    const host = mountTitlebarItems({
      rail: true,
      definitions: [
        {
          id: "fixture",
          windowEntry: async () => ({
            default: (ctx: Context) => {
              ctx.add(TitlebarItem, {
                id: "terminal",
                label: "Terminal",
                run: () => {
                  runs.push("terminal")
                },
              })
            },
          }),
        },
      ],
    })

    await until(() => host.pills().includes("Terminal"))
    await host.press("Terminal")

    const outcome = { pills: host.pills(), runs }

    host.unmount()

    return outcome
  }, modules)

  expect(result).toEqual({ pills: ["Terminal"], runs: ["terminal"] })
})

// A pill shows on every route unless it sets `sessionOnly`, which hides it everywhere but a routed conversation.
test("a session-only pill shows only while a conversation is routed", async ({ page }) => {
  const shown = await page.evaluate(async (modules) => {
    const { mountTitlebarItems, TitlebarItem, until } = await import(modules.fixture)

    const host = mountTitlebarItems({
      definitions: [
        {
          id: "fixture",
          windowEntry: async () => ({
            default: (ctx: Context) => {
              ctx.add(TitlebarItem, { id: "always", label: "Everywhere" })
              ctx.add(TitlebarItem, { id: "conversation", label: "Conversation", sessionOnly: true })
            },
          }),
        },
      ],
    })

    const shown: Record<string, readonly (string | null)[]> = {}

    await until(() => host.pills().includes("Everywhere"))
    shown.home = host.pills()

    for (const [route, path] of [
      ["conversation", host.conversation],
      ["draft", "/new-session?draftId=d_1"],
      ["home again", "/"],
    ] as const) {
      await host.go(path)

      shown[route] = host.pills()
    }

    host.unmount()

    return shown
  }, modules)

  expect(shown).toEqual({
    home: ["Everywhere"],
    conversation: ["Everywhere", "Conversation"],
    draft: ["Everywhere"],
    "home again": ["Everywhere"],
  })
})
