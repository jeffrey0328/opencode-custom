const path = require("node:path")
const fs = require("node:fs/promises")
const { execFileSync } = require("node:child_process")
const { chromium, expect } = require("../../packages/app/node_modules/@playwright/test")
const root = path.resolve(process.argv[2])
const port = Number(process.argv[3])
const mode = process.argv[4] ?? "record"
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function run(app) {
  const entry = (await fs.readFile(path.resolve(root, "../relay34/entry"), "utf8")).trim()
  const origin = new URL(entry).origin
  const button = (name) => app.getByRole("button", { name, exact: true })
  const settings = app.getByTestId("settings-screen")
  const visitors = settings.locator("section").filter({ hasText: "可访问本机的设备" })
  const rowOf = (name) => visitors.locator("div").filter({ hasText: name }).filter({ has: button("撤销访问") }).last()
  const shot = (name) => app.screenshot({ path: path.join(root, `revoke-${name}.png`) })
  // The mock phone and computer are unnamed, so the list shows their first 8 lowercase hex characters.
  const phone = visitors.getByText(/^[0-9a-f]{8}$/).first()
  const laptop = settings.getByText("书房笔记本", { exact: true })

  const openPanel = async () => {
    if (!(await settings.isVisible())) {
      await app.locator("body").click({ position: { x: 10, y: 100 }, force: true })
      await app.keyboard.press("Control+,")
    }
    await expect(settings).toBeVisible()
    await pause(700)
    await settings.getByRole("tab", { name: "设备与连接" }).click({ force: true })
  }

  const showAuthorizations = async () => {
    const toggle = settings.getByRole("switch", { name: "允许手机访问" })
    if (!(await toggle.isChecked())) await toggle.click({ force: true })
    await expect(toggle).toBeChecked()
    await pause(900)
    await expect(async () => {
      await visitors.getByRole("button", { name: "刷新" }).click({ force: true })
      await expect(phone).toBeVisible({ timeout: 2000 })
    }).toPass({ timeout: 15000 })
  }

  if (mode === "setup") {
    await openPanel()
    await showAuthorizations()
    await visitors.getByRole("button", { name: "邀请设备" }).click({ force: true })
    const copy = button("复制链接")
    await expect(copy).toBeEnabled({ timeout: 30000 })
    await pause(500)
    await copy.click({ force: true })
    await pause(600)
    const clipboard = execFileSync("powershell.exe", ["-NoProfile", "-Command", "Get-Clipboard"], {
      encoding: "utf8",
    }).trim()
    const code = /#pair=([A-Za-z0-9_-]{43})$/.exec(clipboard)?.[1]
    if (!code) throw Error("No pairing code on the clipboard")
    const redeem = await fetch(`${origin}/opencode/hub/pair`, {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ code, kind: "desktop", name: "书房笔记本" }),
    })
    if (redeem.status !== 204) throw Error(`Relay rejected the synthetic authorization (${redeem.status})`)
    await app.keyboard.press("Escape")
    await pause(800)
    await expect(async () => {
      await visitors.getByRole("button", { name: "刷新" }).click({ force: true })
      await expect(laptop).toBeVisible({ timeout: 2000 })
    }).toPass({ timeout: 15000 })
    await expect(phone).toBeVisible()
    await shot("authorized")
    await settings.locator(".bean-settings-close").click()
    console.log("SYNTH_READY")
    return
  }

  if (process.env.NATIVE34_WAIT === "1") {
    console.log("READY")
    process.stdin.setEncoding("utf8")
    for await (const line of process.stdin) if (String(line).trim() === "") break
  }

  await pause(1800)
  await openPanel()
  await pause(1600)
  await showAuthorizations()
  await pause(1800)
  await expect(laptop).toBeVisible()
  await shot("before")

  // Revoke only the synthetic laptop, leaving the phone authorized.
  await rowOf("书房笔记本").getByRole("button", { name: "撤销访问" }).click({ force: true })
  await pause(1600)
  await shot("confirm")
  await rowOf("书房笔记本").getByRole("button", { name: "撤销访问" }).click({ force: true })
  await expect(laptop).toHaveCount(0, { timeout: 15000 })
  await pause(1800)

  await visitors.getByRole("button", { name: "刷新" }).click({ force: true })
  await pause(1500)
  await expect(phone).toBeVisible()
  await expect(laptop).toHaveCount(0)
  await pause(1400)
  await shot("after")

  await app.mouse.move(1240, 780)
  await pause(300)
  await app.mouse.move(640, 400)
  await pause(400)
  // Keep repainting until the recorder has asked the capture to stop, so its last frames are written.
  console.log("FINALIZING")
  const refresh = await visitors.getByRole("button", { name: "刷新" }).boundingBox()
  const invite = await visitors.getByRole("button", { name: "邀请设备" }).boundingBox()
  for (let i = 0; i < 4; i++) {
    if (refresh) await app.mouse.move(refresh.x + refresh.width / 2, refresh.y + refresh.height / 2)
    await pause(240)
    if (invite) await app.mouse.move(invite.x + invite.width / 2, invite.y + invite.height / 2)
    await pause(240)
  }
  await app.mouse.move(640, 400)
  await pause(300)
  console.log("DEMO_DONE")
}

;(async () => {
  if (
    !path.basename(path.dirname(root)).startsWith("bean-devices-") ||
    !/^book\d*$/.test(path.basename(root)) ||
    !port
  )
    throw Error("Not a test project")
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { noDefaults: true })
  try {
    const app = browser.contexts()[0].pages().find((page) => page.url().includes("/index.html"))
    if (!app) throw Error("No app page on this debug port")
    app.setDefaultTimeout(15000)
    await run(app)
  } finally {
    await browser.close()
  }
})().catch((error) => {
  console.error(error.message.replace(/#pair=\S+/g, "#pair=…").slice(0, 600))
  process.exitCode = 1
})
