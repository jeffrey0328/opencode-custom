const path = require("node:path")
const fs = require("node:fs/promises")
const { chromium, expect } = require("../../packages/app/node_modules/@playwright/test")
const root = path.resolve(process.argv[2])
const relay = path.resolve(root, "../relay34")
const port = Number(process.argv[3])
const mode = process.argv[4] ?? "demo"
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function run(app) {
  const button = (name) => app.getByRole("button", { name, exact: true })
  const settings = app.getByTestId("settings-screen")
  const row = () => settings.locator('[data-component="settings-server-connection"]').filter({ hasText: "办公室电脑" })
  const device = app.locator(".conversation-device")
  const online = settings.getByText(/在线\s*·\s*自建中转/)
  const shot = (name) => app.screenshot({ path: path.join(root, `demo-${name}.png`) })
  const command = (text) => fs.writeFile(path.join(relay, "command"), text)

  const openPanel = async () => {
    if (!(await settings.isVisible())) {
      await app.locator("body").click({ position: { x: 10, y: 100 }, force: true })
      await app.keyboard.press("Control+,")
    }
    await expect(settings).toBeVisible()
    await pause(700)
    await settings.getByRole("tab", { name: "设备与连接" }).click({ force: true })
  }

  // Demo-only overlay: hides the pairing link before it is typed, so no usable link is ever recorded.
  const maskLink = (box) =>
    app.evaluate(({ x, y, width, height }) => {
      const layer = document.createElement("div")
      layer.id = "demo-link-mask"
      layer.style.cssText = [
        "position:fixed",
        `left:${x - 6}px`,
        `top:${y - 6}px`,
        `width:${width + 12}px`,
        `height:${height + 12}px`,
        "background:#f4f4f5",
        "border:1px solid #d4d4d8",
        "border-radius:8px",
        "z-index:2147483647",
        "display:flex",
        "align-items:center",
        "justify-content:center",
        "font:13px system-ui, sans-serif",
        "color:#52525b",
        "pointer-events:none",
      ].join(";")
      layer.textContent = "演示：配对链接已遮挡"
      document.body.append(layer)
    }, box)
  const unmask = () => app.evaluate(() => document.getElementById("demo-link-mask")?.remove())

  const pair = async (mask) => {
    const input = app.getByPlaceholder("粘贴配对链接")
    await button("添加设备").click({ force: true })
    await pause(900)
    await app.getByRole("menuitem", { name: "配对另一台电脑" }).click({ force: true })
    await expect(input).toBeEditable()
    await pause(500)
    if (mask) {
      await maskLink(await input.boundingBox())
      await pause(1200)
    }
    const previous = await fs.readFile(path.join(relay, "link"), "utf8")
    await command("invite")
    let latest = previous
    let changedAt = 0
    await expect
      .poll(async () => {
        const value = await fs.readFile(path.join(relay, "link"), "utf8")
        if (value !== latest) {
          latest = value
          changedAt = Date.now()
        }
        return latest !== previous && latest.length > 48 && Date.now() - changedAt >= 800
      }, { timeout: 12000 })
      .toBeTruthy()
    await input.fill(latest)
    if (mask) {
      await pause(800)
      await shot("masked")
      await pause(200)
    } else {
      await pause(100)
    }
    await button("连接设备").click({ force: true })
    await expect(input).toBeHidden({ timeout: 45000 })
    if (mask) await unmask()
    await expect(online).toBeVisible({ timeout: 30000 })
  }

  if (mode === "setup") {
    await openPanel()
    if ((await row().count()) === 0) await pair(false)
    await pause(1200)
    console.log("OFFICE_READY")
    return
  }

  if (process.env.NATIVE34_WAIT === "1") {
    console.log("READY")
    process.stdin.setEncoding("utf8")
    for await (const line of process.stdin) if (String(line).trim() === "") break
  }

  await pause(1800)
  await openPanel()
  await pause(1800)
  await shot("settings")

  // Show the phone already authorized for this machine; the recording never revokes it.
  const phoneAccess = settings.getByRole("switch", { name: "允许手机访问" })
  if (!(await phoneAccess.isChecked())) await phoneAccess.click({ force: true })
  await expect(phoneAccess).toBeChecked()
  await pause(1200)
  await expect(async () => {
    await button("刷新").click({ force: true })
    await expect(settings.getByText(/^[0-9a-f]{8}$/)).toBeVisible()
  }).toPass({ timeout: 15000 })
  await pause(2400)
  await shot("authorized")

  // The removal confirmation can be cancelled; the settings dialog stays where it was.
  const removeConfirm = app.getByRole("dialog").filter({ hasText: "移除设备？" })
  await row().getByRole("button", { name: "移除", exact: true }).click({ force: true })
  await expect(removeConfirm).toBeVisible()
  await pause(1400)
  await removeConfirm.getByRole("button", { name: "取消", exact: true }).click({ force: true })
  await expect(removeConfirm).toHaveCount(0, { timeout: 5000 })
  await expect(settings).toBeVisible({ timeout: 5000 })
  await expect(row()).toHaveCount(1, { timeout: 5000 })
  await pause(1400)

  // Remove the connected office computer, then pair it again.
  await row().getByRole("button", { name: "移除", exact: true }).click({ force: true })
  await expect(removeConfirm).toBeVisible()
  await pause(1400)
  await removeConfirm.getByRole("button", { name: "移除", exact: true }).click({ force: true })
  await expect(removeConfirm).toHaveCount(0, { timeout: 5000 })
  await expect(settings).toBeVisible({ timeout: 5000 })
  await expect(row()).toHaveCount(0, { timeout: 30000 })
  await pause(2000)
  await shot("removed")

  await pair(true)
  await pause(2400)
  await shot("repaired")

  if (process.env.DEMO_RECONNECT === "1") {
    await command("offline")
    await expect(row().getByText(/离线/)).toBeVisible({ timeout: 60000 })
    await pause(2200)
    await shot("offline")
    await command("online")
    await expect(row().getByText(/在线/)).toBeVisible({ timeout: 90000 })
    await pause(2400)
    await shot("online")
  }

  await settings.locator(".bean-settings-close").click()
  await pause(1400)
  await device.click()
  await pause(1200)
  await app.getByRole("menuitem", { name: "办公室电脑", exact: true }).click({ force: true })
  await expect(device).toHaveText(/办公室电脑/, { timeout: 20000 })
  await expect(app.getByText("网页批注示例对话", { exact: true }).first()).toBeVisible({ timeout: 30000 })
  await pause(2600)
  await shot("remote")
  await app.getByText("网页批注示例对话", { exact: true }).first().click()
  await pause(3400)
  await shot("conversation")

  await device.click()
  await pause(1000)
  await app.getByRole("menuitem", { name: "本机", exact: true }).click()
  await expect(device).toHaveText(/本机/, { timeout: 20000 })
  await pause(2400)
  await shot("local")
  // Nudge the pointer over empty areas so the window repaints right before the recorder asks ffmpeg to stop.
  await app.mouse.move(1240, 780)
  await pause(300)
  await app.mouse.move(640, 400)
  await pause(400)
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
