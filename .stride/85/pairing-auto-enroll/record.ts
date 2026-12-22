// Records the new-computer scan-pairing flow on the pairing page's Lab state (zh UI), paced for a person to follow.
import { chromium, type Locator, type Page } from "../../../packages/lab/node_modules/@playwright/test/index.mjs"
import { rename, mkdir, rm } from "node:fs/promises"
import { join } from "node:path"

const overlay = "C:/Users/Administrator/.blackbean/skills/jeffrey-agent-toolbox-skill/scripts/demo_overlay.mjs"
const { installOverlay, say, sleep } = await import(overlay)

const lab = "http://127.0.0.1:6110"
const task = import.meta.dir
const videos = join(task, "video-tmp")
const output = join(task, "pairing-auto-enroll.webm")

// The pointer position is tracked so every travel starts where the last one ended.
let pointer = { x: 640, y: 120 }

// Moves the visible pointer to the centre of the control over about `ms`, in small steps, then rests before a click.
async function glideTo(page: Page, target: Locator, ms = 1000) {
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
  await sleep(500)
}

async function click(page: Page, target: Locator) {
  await glideTo(page, target)
  await page.mouse.down()
  await sleep(80)
  await page.mouse.up()
}

await rm(videos, { recursive: true, force: true })
await mkdir(videos, { recursive: true })

const browser = await chromium.launch({ headless: true })
const context = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  recordVideo: { dir: videos, size: { width: 1280, height: 800 } },
})
const page = await context.newPage()

await page.goto(`${lab}/?id=plugins-pairing--first-pairing&globals=locale:zh`)
await page.locator("#lab-root").waitFor({ state: "visible", timeout: 30_000 })
await installOverlay(page)
await page.mouse.move(pointer.x, pointer.y)

// The new page holds for a reader before anything moves.
await say(page, "新电脑：还没有设备码")
await sleep(2500)

const show = page.getByRole("button", { name: /二维码/ }).first()
await say(page, "点击「显示二维码」")
await click(page, show)
// The click settles before the next caption.
await sleep(1500)
await say(page, "电脑自动领取设备码，二维码直接出现")
await page.getByRole("img").first().waitFor({ state: "visible", timeout: 15_000 })
await sleep(2500)

// The final result holds for at least three seconds.
await say(page, "无需管理员发码；手机扫码后仍需本机确认")
await sleep(3500)

const video = page.video()
await context.close()
await browser.close()

const recorded = await video?.path()
if (!recorded) throw new Error("No video was recorded")
await rename(recorded, output)
await rm(videos, { recursive: true, force: true })
console.log(output)
