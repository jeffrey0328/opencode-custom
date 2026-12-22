// Records the permission card on the phone web build (390 x 844, touch, zh) with both formerly disabled options selectable.
// Run with the app dev server up: packages/app `VITE_OPENCODE_TEST_FIXTURES=1 bun run dev -- --port 3000 --strictPort`.
import { chromium, expect, type Locator, type Page } from "../../packages/app/node_modules/@playwright/test/index.mjs"
import { mkdir, rename, rm } from "node:fs/promises"
import { join } from "node:path"
import { sessionHref, seed } from "../../packages/app/e2e/utils/app.ts"
import { mockWorkspace } from "../../packages/app/e2e/utils/workspace.ts"
import { commandKey } from "../../packages/core/src/shell/permissions.ts"

const overlay = "C:/Users/Administrator/.blackbean/skills/jeffrey-agent-toolbox-skill/scripts/demo_overlay.mjs"
const { installOverlay, say, sleep } = await import(overlay)

const base = "http://127.0.0.1:3000"
const task = import.meta.dir
const frames = join(task, "frames")
const videos = join(task, "video-tmp")
const output = join(task, "permission-card-phone-zh.webm")

const directory = "D:/ProductDev/opencode-custom/.worktrees/task-90"
const sessionID = "ses_phone_permission"
const command = 'printf hello > marker\necho "'

// The unanalyzed command's shell request, keyed exactly as the core producer keys it.
const request = {
  id: "per_phone_permission",
  sessionID,
  action: "shell",
  resources: [command],
  metadata: { reason: "unterminated-quote" },
  exact: commandKey({ command, directory, environment: "local" }),
}

// The pointer position is tracked so every travel starts where the last one ended.
let pointer = { x: 195, y: 420 }

async function travel(page: Page, target: Locator, ms: number) {
  await target.waitFor({ state: "visible" })
  const box = await target.boundingBox()
  if (!box) throw new Error("The control has no bounding box")
  const end = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  const steps = Math.max(10, Math.round(ms / 20))
  for (let index = 1; index <= steps; index++) {
    const t = index / steps
    await page.mouse.move(pointer.x + (end.x - pointer.x) * t, pointer.y + (end.y - pointer.y) * t)
    await sleep(ms / steps)
  }
  pointer = end
  return end
}

// Travels to the control, rests half a second, taps it, then holds for the settle.
async function tap(page: Page, target: Locator) {
  const end = await travel(page, target, 1000)
  await sleep(500)
  await page.touchscreen.tap(end.x, end.y)
  await sleep(1500)
}

await rm(videos, { recursive: true, force: true })
await mkdir(videos, { recursive: true })
await mkdir(frames, { recursive: true })

const browser = await chromium.launch({ headless: true })
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
  locale: "zh-CN",
  recordVideo: { dir: videos, size: { width: 390, height: 844 } },
})
const page = await context.newPage()

await seed(page, { locale: "zh", tabs: [sessionID] })
await mockWorkspace(page, {
  name: "Phone permission",
  directory,
  sessions: [{ id: sessionID, title: "Phone permission card" }],
  sessionPermissions: { [sessionID]: [request] },
  onPermissionReply: () => undefined,
})
await page.goto(`${base}${sessionHref(sessionID)}`)

const dock = page.locator('[data-component="dock-prompt"][data-kind="permission"]')
const sessionOption = dock.getByRole("radio", { name: /Allow in this conversation/ })
const alwaysOption = dock.getByRole("radio", { name: /始终允许/ })
await sessionOption.waitFor({ state: "visible", timeout: 30_000 })
await installOverlay(page)
await page.mouse.move(pointer.x, pointer.y)

await say(page, "权限请求：未分析的命令")
await page.screenshot({ path: join(frames, "01-start.png") })
await sleep(2500)

await say(page, "选择「在此对话中允许」")
await tap(page, sessionOption)
await expect(sessionOption).toBeChecked()
await page.screenshot({ path: join(frames, "02-session-selected.png") })

await say(page, "选择「始终允许」")
await tap(page, alwaysOption)
await expect(alwaysOption).toBeChecked()
await page.screenshot({ path: join(frames, "03-always-selected.png") })

await say(page, "两个选项都可以选择")
await sleep(3500)
await page.screenshot({ path: join(frames, "04-final.png") })

const video = page.video()
await context.close()
await browser.close()

const recorded = await video?.path()
if (!recorded) throw new Error("No video was recorded")
await rename(recorded, output)
await rm(videos, { recursive: true, force: true })
console.log(output)
