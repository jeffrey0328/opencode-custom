import { expect, test } from "bun:test"
import { Command, MenuItem, Page, Panel, Plugin, Style, TitlebarItem } from "@opencode/plugin/gui"
import { evaluatePluginBundle, inertModule } from "@opencode/plugin/gui/host"

const file = Bun.file(new URL("../dist/gui-experimental.cjs", import.meta.url))

// Skipped until `vite build` has written dist; this test never builds.
const built = await file.exists()

const sdk = { Command, MenuItem, Page, Panel, Plugin, Style, TitlebarItem }

function load(host: Record<string, unknown>, code: string) {
  return evaluatePluginBundle(code, {
    process: "window",
    require: (name) => {
      if (name === "@opencode/plugin/gui") return host

      if (name === "solid-js" || name === "solid-js/web") return inertModule(name)

      throw new Error(`not shared: ${name}`)
    },
  })
}

function setupWith(host: Record<string, unknown>, code: string) {
  const bundle = load(host, code)
  const added: { registry: unknown; item: unknown }[] = []
  const toasts: { title: string }[] = []
  const english: Record<string, string> = bundle.definition.i18n?.en ?? {}
  const ctx = {
    id: "stats",
    t: (key: string) => english[key] ?? key,
    plural: (key: string) => english[key] ?? key,
    add(registry: unknown, item: unknown) {
      added.push({ registry, item: typeof item === "function" ? item() : item })

      return () => undefined
    },
    sessions: { current: () => undefined },
    locale: { locale: () => "en-US" },
    toast: {
      show(options: { title: string }) {
        toasts.push(options)
      },
    },
  }

  bundle.setup?.(ctx as never)

  return { added, toasts }
}

test.skipIf(!built)("the host's evaluator accepts the built GUI bundle as a window plugin", async () => {
  const bundle = evaluatePluginBundle(await file.text(), {
    process: "window",
    require: (name) => {
      if (name === "@opencode/plugin/gui") return { Plugin }

      if (name === "solid-js" || name === "solid-js/web") return inertModule(name)

      throw new Error(`not shared: ${name}`)
    },
  })

  expect(bundle.setup).toBeFunction()
  expect(bundle.main).toBeUndefined()
  expect(bundle.definition.i18n?.en["tab.title"]).toBe("Stats")
  expect(Object.keys(bundle.definition.i18n ?? {}).sort()).toEqual(["en", "zh"])
})

test.skipIf(!built)(
  "on an app with plugin pages, the bundle registers the stats page and a titlebar item that opens it",
  async () => {
    const { added } = setupWith(sdk, await file.text())
    const page = added.find((entry) => entry.registry === Page)?.item as { id: string; title: string } | undefined
    const pill = added.find((entry) => entry.registry === TitlebarItem)?.item as
      | { id: string; label: string; page?: string; run?: unknown }
      | undefined

    expect(page?.id).toBe("stats")
    expect(page?.title).toBe("Conversation stats")
    expect(pill).toMatchObject({ id: "stats", label: "Conversation stats", page: "stats" })
    expect(pill?.run).toBeUndefined()
  },
)

test.skipIf(!built)("on an app without plugin pages, the titlebar item shows a notice instead of a page", async () => {
  const { added, toasts } = setupWith({ ...sdk, Page: undefined }, await file.text())
  const pill = added.find((entry) => entry.registry === TitlebarItem)?.item as
    | { id: string; page?: string; run?: () => void }
    | undefined

  expect(added.some((entry) => entry.registry === Page)).toBe(false)
  expect(pill?.id).toBe("stats")
  expect(pill?.page).toBeUndefined()

  pill?.run?.()

  expect(toasts).toEqual([{ title: "Update the app to open the stats page" }])
})
