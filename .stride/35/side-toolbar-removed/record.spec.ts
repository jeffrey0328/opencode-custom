// Recording script for task 35's side-toolbar removal demo (黑豆-261-侧边工具栏移除). Not a keeper test: the
// waitForTimeout calls pace the video for the viewer, which a regression test would never do. Run it by copying
// into packages/app/e2e/ as side-toolbar-record.spec.ts and running `bun run test:e2e -- e2e/side-toolbar-record.spec.ts`.
import { expect, test, type Page } from "@playwright/test"
import { mkdirSync } from "node:fs"
import { SERVER, project } from "./utils/app"
import { fileNode, mockWorkspace } from "./utils/workspace"

test.use({
  locale: "zh-CN",
  viewport: { width: 1286, height: 852 },
  serviceWorkers: "block",
  video: "on",
})
test.describe.configure({ mode: "serial" })

// Resolved from the packages/app working directory.
const OUT = "../../.stride/35/side-toolbar-removed"
mkdirSync(OUT, { recursive: true })

const pause = (page: Page, ms: number) => page.waitForTimeout(ms)
const shot = (page: Page, name: string) => page.screenshot({ path: `${OUT}/${name}` })

test("demo: 侧边工作区无工具栏，右键菜单切换工具并整页打开", async ({ page }) => {
  const demo = project({ id: "proj_side_toolbar_demo", name: "侧栏演示", directory: "C:/OpenCode/SideToolbarDemo" })

  await mockWorkspace(page, {
    name: "SideToolbarDemo",
    project: demo,
    fileList: () => [fileNode(demo.directory, "README.md"), fileNode(demo.directory, "notes.md")],
    fileContent: () => ({ type: "text", content: "# 演示\n\n侧边工作区不再显示工具栏。" }),
    seed: {
      usedProjects: { local: [demo.id] },
      tabs: [],
      locale: "zh",
      settings: { appearance: { conversationSidebar: true } },
    },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)
  await expect(page.locator('[data-component="new-session"]')).toBeVisible({ timeout: 30_000 })
  await pause(page, 800)

  const panel = page.locator("#review-panel")
  const toggle = page.locator('[data-slot="session-workspace-toggle"]').getByRole("button", { name: "切换工作区", exact: true })
  // The side region renders no workspace toolbar for any tool; the independent head keeps it.
  const sideToolbar = () => panel.getByRole("navigation", { name: "工作区工具" })

  // 1. 选择工具：侧边区域顶部没有工具栏行。
  await toggle.click()
  await expect(panel.getByText("选择要打开的页面", { exact: true })).toBeVisible()
  await expect(sideToolbar()).toHaveCount(0)
  await pause(page, 1400)
  await shot(page, "01-选择工具-无工具栏.png")

  // 2. 审查：工具面板直接贴在标签栏下，顶部没有工具栏。
  await panel.locator(".workspace-chooser").getByRole("button", { name: "审查", exact: true }).click()
  const reviewTab = panel.getByRole("tab", { name: "审查", exact: true })
  await expect(reviewTab).toHaveAttribute("aria-selected", "true")
  await expect(sideToolbar()).toHaveCount(0)
  await pause(page, 1400)
  await shot(page, "02-侧边审查-无工具栏.png")

  // 3. 右键标签：菜单带着原工具栏的两项动作——整页打开与切换工作区工具。
  await reviewTab.click({ button: "right" })
  await expect(page.getByRole("menuitem", { name: "整页打开", exact: true })).toBeVisible()
  await expect(page.getByRole("menuitem", { name: "切换工作区工具", exact: true })).toBeVisible()
  await pause(page, 1200)
  await shot(page, "03-右键菜单.png")

  // 4. 整页打开：独立窗口保留返回、标题与并排显示。
  await page.getByRole("menuitem", { name: "整页打开", exact: true }).click()
  const head = page.locator('[data-slot="session-side-panel-presence"] .workspace-toolbar[data-independent]')
  await expect(head).toBeVisible()
  await expect(head.getByRole("button", { name: "返回", exact: true })).toBeVisible()
  await expect(head.getByRole("button", { name: "在右侧并排显示", exact: true })).toBeVisible()
  await pause(page, 1600)
  await shot(page, "04-独立窗口-保留工具栏.png")

  // 5. 并排显示：回到侧边，侧边依旧没有工具栏。
  await head.getByRole("button", { name: "在右侧并排显示", exact: true }).click()
  await expect(reviewTab).toHaveAttribute("aria-selected", "true")
  await expect(sideToolbar()).toHaveCount(0)
  await pause(page, 1400)
  await shot(page, "05-并排回侧边-无工具栏.png")

  // 6. 切换工具：同一右键菜单的子菜单，键盘可达，就地换成文件。
  await reviewTab.click({ button: "right" })
  const switchItem = page.getByRole("menuitem", { name: "切换工作区工具", exact: true })
  await switchItem.focus()
  await switchItem.press("Enter")
  await expect(page.getByRole("menuitemcheckbox", { name: "文件", exact: true })).toBeVisible()
  await pause(page, 1000)
  await shot(page, "06-切换子菜单.png")
  await page.getByRole("menuitemcheckbox", { name: "文件", exact: true }).click()
  await expect(reviewTab).toHaveCount(0)
  await expect(sideToolbar()).toHaveCount(0)
  await pause(page, 1400)
  await shot(page, "07-切换为文件-无工具栏.png")

  const video = page.video()
  await page.close()
  await video?.saveAs(`${OUT}/演示.webm`)
})