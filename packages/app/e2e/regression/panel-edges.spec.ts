import { expect, test, type Locator, type Page } from "@playwright/test"
import { project, seed, SERVER, sessionHref } from "../utils/app"
import { fixture, installStressSessionTabs, mockStressTimeline } from "../utils/session-fixture"
import { mockWorkspace, newSessionLocation } from "../utils/workspace"

test.use({ viewport: { width: 1440, height: 900 } })

// Samples every frame of a click toggle until the edge has rested for 300 ms: the moving edge, and the gap from the
// element before it to the one after.
async function trace(page: Page, toggle: Locator, before: string, after: string) {
  const frames = page.evaluate(
    ([before, after]) =>
      new Promise<{ edge: number; gap?: number }[]>((resolve) => {
        const start = performance.now()
        const out: { edge: number; gap?: number }[] = []
        let changed: number | undefined

        const tick = (now: number) => {
          const a = document.querySelector(before)?.getBoundingClientRect()
          const b = document.querySelector(after)?.getBoundingClientRect()
          const edge = (a ?? b)!.right

          if (out.length && edge !== out.at(-1)!.edge) changed = now
          // A settled-closed panel leaves the row, so the gap only holds while it has width.
          out.push({ edge, gap: a && b && b.width > 0 ? b.left - a.right : undefined })

          if (changed === undefined ? now - start < 10_000 : now - changed < 300) return requestAnimationFrame(tick)
          resolve(out)
        }

        requestAnimationFrame(tick)
      }),
    [before, after] as const,
  )

  await toggle.click({ force: true })

  return frames
}

test("the content beside a panel follows the panel's edge on every frame of a toggle", async ({ page }) => {
  await mockStressTimeline(page)
  await installStressSessionTabs(page)
  // Half speed, so even a slow runner draws several frames of each flight.
  await seed(page, {
    settings: { appearance: { tabLayout: "vertical", sidebarOpen: true } },
    storage: { "opencode.motion.v2": { speed: 0.5 } },
  })
  await page.goto(sessionHref(fixture.targetID))
  await expect(page.getByRole("heading", { name: fixture.expected.targetTitle })).toBeVisible()

  const sidebar = page
    .locator(
      '[data-slot="vertical-tabs-sidebar"] button[aria-controls="vertical-tabs-sidebar"], [data-slot="collapsed-sidebar-toggle"] button[aria-controls="vertical-tabs-sidebar"]',
    )
    .locator("visible=true")
    .first()

  // The header and the open panel's strip each hold a copy; only the one showing can be clicked.
  const review = page
    .locator('[data-slot="session-review-toggle"] button, [data-slot="session-review-panel-toggle"] button')
    .locator("visible=true")

  const runs = [
    { toggle: sidebar, before: '[data-slot="vertical-tabs-mount"]', after: "main", gap: 0 },
    { toggle: sidebar, before: '[data-slot="vertical-tabs-mount"]', after: "main", gap: 0 },
    { toggle: review, before: '[data-slot="session-chat-panel"]', after: "#review-panel", gap: 8 },
    { toggle: review, before: '[data-slot="session-chat-panel"]', after: "#review-panel", gap: 8 },
  ]

  for (const run of runs) {
    const frames = await trace(page, run.toggle, run.before, run.after)
    const edges = frames.map((frame) => frame.edge)
    // The toggle animates over several frames rather than jumping to its end, and never doubles back.
    expect(new Set(edges.map(Math.round)).size).toBeGreaterThan(3)
    const steps = edges.slice(1).map((edge, index) => edge - edges[index])
    expect(steps.every((step) => step >= -0.5) || steps.every((step) => step <= 0.5)).toBe(true)
    frames.flatMap((frame) => frame.gap ?? []).forEach((gap) => expect(gap).toBeCloseTo(run.gap, 0))
  }
})

test("desktop project panels restore their widths and open states independently", async ({ page }) => {
  const alpha = project({ id: "proj_edges_alpha", name: "Edges Alpha", directory: "C:/OpenCode/EdgesAlpha" })
  const beta = project({ id: "proj_edges_beta", name: "Edges Beta", directory: "C:/OpenCode/EdgesBeta" })
  await mockWorkspace(page, {
    name: "EdgesAlpha",
    project: alpha,
    projects: () => [alpha, beta],
    sessions: [],
    seed: { usedProjects: { local: [alpha.id, beta.id] }, tabs: [] },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  const editor = page.locator('[data-component="composer-editor"]')
  await expect(editor).toBeEditable()
  const picker = newSessionLocation(page)
  await picker.click()
  await page.getByRole("option").filter({ hasText: "Edges Alpha" }).click()
  await expect(picker).toContainText("Edges Alpha")

  const sidebar = page.locator('[data-slot="vertical-tabs-sidebar"]')
  const sidebarToggle = page.locator('.conversation-sidebar button[aria-controls="vertical-tabs-sidebar"]')

  const collapsedToggle = page.locator(
    '[data-slot="collapsed-sidebar-toggle"] button[aria-controls="vertical-tabs-sidebar"]',
  )

  const leftHandle = page.getByRole("separator", { name: "Resize sidebar" })
  const rightToggle = page.locator('[data-slot="session-review-toggle"] button')
  const panel = page.locator("#review-panel")
  const rightHandle = page.getByRole("separator", { name: "Resize workspace" })
  const width = (locator: Locator) => locator.evaluate((element) => Math.round(element.getBoundingClientRect().width))

  const drag = async (handle: Locator, delta: number) => {
    await expect(handle).toBeVisible()
    const box = await handle.boundingBox()

    if (!box) throw new Error("Resize handle has no box")

    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + delta, box.y + box.height / 2, { steps: 5 })
    await page.mouse.up()
  }

  await rightToggle.click()
  await expect(panel).toBeVisible()
  const toolbar = page.getByRole("navigation", { name: "Workspace tools" })
  const strip = page.locator('[data-pane-strip="side"]')
  await panel.locator(".workspace-chooser").getByRole("button", { name: "Review", exact: true }).click()
  await expect(toolbar.getByRole("button", { name: "Switch workspace tool", exact: true })).toContainText("Review")
  await toolbar.getByRole("button", { name: "Open in independent tab", exact: true }).click()
  await expect(page.getByRole("button", { name: "Back to conversation", exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Back to conversation", exact: true }).click()
  await expect(editor).toBeEditable()
  const toggleX = (await rightToggle.boundingBox())!.x
  await drag(leftHandle, 60)
  await drag(rightHandle, -70)
  await expect.poll(() => width(sidebar)).toBe(338)
  await expect.poll(() => width(panel)).toBe(474)
  await expect.poll(async () => Math.round((await rightToggle.boundingBox())!.x)).toBe(Math.round(toggleX))
  await picker.click()
  await page.getByRole("option").filter({ hasText: "Edges Beta" }).click()
  await expect(picker).toContainText("Edges Beta")
  await expect.poll(() => width(sidebar)).toBe(278)
  await expect(panel).toBeHidden()
  await expect(strip.getByRole("tab").filter({ hasText: "Review" })).toHaveCount(0)
  await picker.click()
  await page.getByRole("option").filter({ hasText: "Edges Alpha" }).click()
  await expect(picker).toContainText("Edges Alpha")
  await expect.poll(() => width(sidebar)).toBe(338)
  await expect.poll(() => width(panel)).toBe(474)
  await expect(toolbar.getByRole("button", { name: "Switch workspace tool", exact: true })).toContainText("Review")
  await expect(strip.getByRole("tab").filter({ hasText: "Review" })).toHaveAttribute("aria-selected", "true")
  await expect(sidebar).toHaveAttribute("data-state", "open")
  await sidebarToggle.click()
  await rightToggle.click()
  await expect(sidebar).toHaveAttribute("data-state", "closed")
  await expect(panel).toBeHidden()
  await picker.click()
  await page.getByRole("option").filter({ hasText: "Edges Beta" }).click()
  await expect(picker).toContainText("Edges Beta")
  await expect(sidebar).toHaveAttribute("data-state", "open")
  await rightToggle.click()
  await expect(panel).toBeVisible()
  await picker.click()
  await page.getByRole("option").filter({ hasText: "Edges Alpha" }).click()
  await expect(picker).toContainText("Edges Alpha")
  await expect(sidebar).toHaveAttribute("data-state", "closed")
  await expect(panel).toBeHidden()
  await collapsedToggle.click()
  await rightToggle.click()
  await expect(sidebar).toHaveAttribute("data-state", "open")
  await expect.poll(() => width(sidebar)).toBe(338)
  await expect.poll(() => width(panel)).toBe(474)
  await leftHandle.dblclick()
  await rightHandle.dblclick()
  await expect.poll(() => width(sidebar)).toBe(278)
  await expect.poll(() => width(panel)).toBe(404)
  await expect.poll(async () => Math.round((await rightToggle.boundingBox())!.x)).toBe(Math.round(toggleX))
  await leftHandle.press("ArrowRight")
  await rightHandle.press("ArrowLeft")
  await expect.poll(() => width(sidebar)).toBe(302)
  await expect.poll(() => width(panel)).toBe(428)
  await leftHandle.press("Enter")
  await rightHandle.press("Enter")
  await expect.poll(() => width(sidebar)).toBe(278)
  await expect.poll(() => width(panel)).toBe(404)
})
