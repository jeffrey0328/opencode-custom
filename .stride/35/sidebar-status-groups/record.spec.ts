// Recording script for task 35's sidebar status-groups demo (黑豆-270-侧边栏状态组). Not a keeper test: the
// waitForTimeout calls pace the video for the viewer, which a regression test would never do. Run it by copying
// into packages/app/e2e/ as sidebar-status-record.spec.ts, with the app built (VITE_OPENCODE_TEST_FIXTURES=1
// bun run build) and served, then `PLAYWRIGHT_BUILD=1 PLAYWRIGHT_BASE_URL=http://127.0.0.1:<port>
// bun run test:e2e -- e2e/sidebar-status-record.spec.ts`.
import { expect, test, type Page } from "@playwright/test"
import { mkdirSync } from "node:fs"
import { SERVER, T0, project } from "./utils/app"
import { mockWorkspace } from "./utils/workspace"

test.use({
  locale: "zh-CN",
  viewport: { width: 1286, height: 852 },
  serviceWorkers: "block",
  video: "on",
})
test.describe.configure({ mode: "serial" })

// Resolved from the packages/app working directory.
const OUT = "../../.stride/35/sidebar-status-groups"
mkdirSync(OUT, { recursive: true })

const pause = (page: Page, ms: number) => page.waitForTimeout(ms)
const shot = (page: Page, name: string) => page.screenshot({ path: `${OUT}/${name}` })

test("demo: 侧边栏项目限五条、三个状态组双入口、各组折叠与记忆", async ({ page }) => {
  // The demo paces itself for the viewer; the default 60s budget does not fit the pauses and the reload.
  test.setTimeout(150_000)
  const demo = project({ id: "proj_sidebar_status_demo", name: "侧栏状态演示", directory: "C:/OpenCode/SidebarStatusDemo" })

  await mockWorkspace(page, {
    name: "SidebarStatusDemo",
    project: demo,
    sessions: [
      { id: "ses_demo_running", title: "正在运行的对话", time: { created: T0, updated: T0 + 6 } },
      { id: "ses_demo_perm", title: "等待批准的对话", time: { created: T0, updated: T0 + 5 } },
      {
        id: "ses_demo_failed",
        title: "失败的对话",
        outcome: "failed",
        time: { created: T0, updated: T0 + 4, idle: T0 + 4 },
      },
      {
        id: "ses_demo_pinned",
        title: "置顶的对话",
        time: { created: T0, updated: T0 + 3, idle: T0 + 3, viewed: T0 + 3 },
      },
      {
        id: "ses_demo_done",
        title: "已完成的对话",
        time: { created: T0, updated: T0 + 2, idle: T0 + 2, viewed: T0 + 2 },
      },
      {
        id: "ses_demo_older_a",
        title: "较早的对话甲",
        time: { created: T0, updated: T0 + 1, idle: T0 + 1, viewed: T0 + 1 },
      },
      { id: "ses_demo_older_b", title: "较早的对话乙", time: { created: T0, updated: T0, idle: T0, viewed: T0 } },
    ],
    sessionStatus: { ses_demo_running: { type: "running" } },
    sessionPermissions: {
      ses_demo_perm: [
        {
          id: "permission-demo",
          sessionID: "ses_demo_perm",
          action: "shell",
          resources: ["git status"],
          metadata: {},
          save: [],
        },
      ],
    },
    seed: {
      usedProjects: { local: [demo.id] },
      tabs: [],
      locale: "zh",
      settings: { appearance: { conversationSidebar: true, sidebarOpen: true } },
    },
  })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: SERVER })}`)

  const sidebar = page.locator("#vertical-tabs-sidebar")
  await expect(sidebar.getByRole("group", { name: "侧栏状态演示", exact: true })).toBeVisible({ timeout: 30_000 })
  await pause(page, 1000)

  const working = sidebar.getByRole("group", { name: "进行中", exact: true })
  const attention = sidebar.getByRole("group", { name: "待确认", exact: true })
  const completed = sidebar.getByRole("group", { name: "已完成", exact: true })
  const projectSection = sidebar
    .getByRole("group", { name: "侧栏状态演示", exact: true })
    .locator("xpath=ancestor::section[1]")
  const projectRows = projectSection.locator(".conversation-row")

  // 1. 初始状态：置顶区为空时不出现；进行中/待确认/已完成三组按状态列出对话，失败归待确认；
  // 项目只列最新 5 条，末尾是「查看更多」。
  await expect(working.locator(".conversation-row")).toHaveCount(1)
  await expect(attention.locator(".conversation-row")).toHaveCount(2)
  await expect(completed.locator(".conversation-row")).toHaveCount(4)
  await expect(projectRows).toHaveCount(5)
  await expect(projectSection.getByRole("button", { name: "查看更多", exact: true })).toBeVisible()
  await pause(page, 1800)
  await shot(page, "01-初始-三状态组与项目限五条.png")

  // 2. 「查看更多」展开项目全部 7 条，「收起」回到 5 条。
  await projectSection.getByRole("button", { name: "查看更多", exact: true }).click()
  await expect(projectRows).toHaveCount(7)
  await pause(page, 1500)
  await shot(page, "02-查看更多-全部七条.png")
  await projectSection.getByRole("button", { name: "收起", exact: true }).click()
  await expect(projectRows).toHaveCount(5)
  await pause(page, 900)

  // 3. 双入口：从「待确认」组打开「失败的对话」。
  await attention.getByRole("button", { name: "失败的对话", exact: true }).click()
  await expect(page.getByRole("heading", { name: "失败的对话", exact: true })).toBeVisible({ timeout: 30_000 })
  await pause(page, 1500)
  await shot(page, "03-待确认组入口打开.png")

  // 4. 同一条对话仍在项目里；回到首页后从项目入口打开，打开的是同一条。
  await page.getByRole("button", { name: "首页", exact: true }).click()
  await pause(page, 1200)
  await projectSection.getByRole("button", { name: "失败的对话", exact: true }).click()
  await expect(page.getByRole("heading", { name: "失败的对话", exact: true })).toBeVisible({ timeout: 30_000 })
  await pause(page, 1300)
  await shot(page, "04-项目入口打开同一条.png")

  // 5. 置顶一条对话；再收起置顶区、进行中、待确认与项目。收起的项目仍保留需用户处理的「等待批准的对话」。
  await projectSection.getByRole("button", { name: "置顶的对话", exact: true }).click({ button: "right" })
  await page.getByRole("menuitem", { name: "置顶对话", exact: true }).click()
  const pinnedSection = page.getByRole("region", { name: "置顶对话", exact: true })
  await expect(pinnedSection.getByRole("button", { name: "置顶的对话", exact: true })).toBeVisible()
  await pause(page, 1100)

  await pinnedSection.getByRole("button", { name: "置顶", exact: true }).click()
  await sidebar.getByRole("button", { name: "进行中", exact: true }).click()
  await sidebar.getByRole("button", { name: "待确认", exact: true }).click()
  await sidebar.getByRole("button", { name: "侧栏状态演示", exact: true }).click()
  await expect(pinnedSection.getByRole("button", { name: "置顶的对话", exact: true })).toHaveCount(0)
  await expect(working.locator(".conversation-row")).toHaveCount(0)
  await expect(attention.locator(".conversation-row")).toHaveCount(0)
  await expect(projectSection.getByRole("button", { name: "等待批准的对话", exact: true })).toBeVisible()
  await expect(projectRows).toHaveCount(1)
  await pause(page, 1500)
  await shot(page, "05-置顶与状态组与项目折叠.png")

  // 6. 重载：折叠状态按组键记住，四处仍折叠。
  await page.reload()
  await expect(sidebar.getByRole("button", { name: "侧栏状态演示", exact: true })).toBeVisible({ timeout: 30_000 })
  await expect(sidebar.getByRole("button", { name: "进行中", exact: true })).toHaveAttribute("aria-expanded", "false")
  await expect(sidebar.getByRole("button", { name: "待确认", exact: true })).toHaveAttribute("aria-expanded", "false")
  await expect(sidebar.getByRole("button", { name: "侧栏状态演示", exact: true })).toHaveAttribute("aria-expanded", "false")
  await expect(pinnedSection.getByRole("button", { name: "置顶", exact: true })).toHaveAttribute("aria-expanded", "false")
  await pause(page, 1500)
  await shot(page, "06-重载后仍折叠.png")

  const video = page.video()
  await page.close()
  await video?.saveAs(`${OUT}/演示.webm`)
})
