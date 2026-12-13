const path = require("node:path")
const fs = require("node:fs/promises")
const { chromium, expect } = require("../../packages/app/node_modules/@playwright/test")
const root = path.resolve(process.argv[2])
const relay = path.resolve(root, "../relay34")
const port = Number(process.argv[3])
const mode = process.argv[5] ?? "inspect"

async function run(app) {
  const button = (name) => app.getByRole("button", {name, exact:true})
  const settings = app.getByTestId("settings-screen")
  const shot = (name) => app.screenshot({path: path.join(root, `${name}.png`)})
  const panel = async () => {
    if (!await settings.isVisible()) {
      await app.locator("body").click({position:{x:10,y:100},force:true})
      await app.keyboard.press("Control+,")
    }
    await settings.getByRole("tab",{name:"设备与连接"}).click({force:true})
    await expect(button("添加设备")).toBeVisible()
  }
  const command = (text) => fs.writeFile(path.join(relay, "command"), text)
  const device = app.locator(".conversation-device")
  const choose = async (name) => {
    await device.click()
    await app.getByRole("menuitem", {name,exact:true}).click()
    await expect(device).toHaveText(name)
  }
  const online = app.getByText(/在线\s*·\s*自建中转/)
  if (mode === "inspect") {
    await panel()
    await expect(button("邀请设备")).toBeVisible()
    console.log((await settings.innerText()).slice(-380))
    await shot("connections")
    return
  }
  if (mode === "state") {
    console.log((await app.locator("body").innerText()).slice(-460))
    return
  }
  if (mode === "enable") {
    await panel()
    const toggle = settings.getByRole("switch",{name:"允许手机访问"})
    if (!await toggle.isChecked()) await toggle.click({force:true})
    await expect(toggle).toBeChecked()
    await expect(button("刷新")).toBeEnabled()
    await expect(async () => {
      await button("刷新").click({force:true})
      await expect(settings.getByRole("button",{name:"撤销访问"}).first()).toBeVisible({timeout:2000})
    }).toPass({timeout:15000})
    await shot("authorized")
    return
  }
  if (mode === "disable") {
    await panel()
    const toggle = settings.getByRole("switch",{name:"允许手机访问"})
    if (await toggle.isChecked()) await toggle.click({force:true})
    await expect(toggle).not.toBeChecked()
    return
  }
  if (mode === "join") {
    const input = app.getByPlaceholder("粘贴配对链接")
    if (!await input.isVisible()) {
      await panel()
      await button("添加设备").click({force:true})
      await app.getByRole("menuitem",{name:"配对另一台电脑"}).click({force:true})
    }
    await expect(input).toBeEditable()
    const previous = await fs.readFile(path.join(relay,"link"),"utf8")
    await command("invite")
    let latest = previous
    let changedAt = 0
    await expect.poll(async () => {
      const value = await fs.readFile(path.join(relay,"link"),"utf8")
      if (value !== latest) { latest = value; changedAt = Date.now() }
      return latest !== previous && latest.length > 48 && Date.now() - changedAt >= 1000
    }, {timeout: 10000}).toBeTruthy()
    await input.fill(latest)
    await button("连接设备").click({force:true})
    await expect(input).toBeHidden({timeout:30000})
    await expect(online).toBeVisible({timeout:30000})
    await shot("paired")
    return
  }
  if (mode === "switch") {
    if(await settings.isVisible()) await settings.locator(".bean-settings-close").click()
    await choose("办公室电脑")
    await expect(app.getByText("网页批注示例对话",{exact:true}).first()).toBeVisible()
    await shot("remote")
    return
  }
  if (mode === "reconnect") {
    await panel()
    const row = settings.locator('[data-component="settings-server-connection"]').filter({hasText:"办公室电脑"})
    try {
      await command("offline")
      await expect(row.getByText(/离线/)).toBeVisible({timeout:45000})
      await command("online")
      await expect(row.getByText(/在线/)).toBeVisible({timeout:60000})
    } finally {
      await command("online")
    }
    return
  }
  if (mode === "revoke") {
    await panel()
    const toggle = settings.getByRole("switch",{name:"允许手机访问"})
    if (await toggle.isChecked()) await toggle.click({force:true})
    await toggle.click({force:true})
    await expect(async () => {
      await button("刷新").click({force:true})
      await expect(app.getByText("书房笔记本",{exact:true})).toBeVisible({timeout:2000})
    }).toPass({timeout:15000})
    const visitors = settings.locator("section").filter({hasText:"可访问本机的设备"})
    const count = await visitors.getByRole("button",{name:"撤销访问"}).count()
    const row = settings.locator("section").filter({hasText:"可访问本机的设备"}).locator("div").filter({hasText:"书房笔记本"}).filter({has:button("撤销访问")}).last()
    await row.getByRole("button",{name:"撤销访问"}).click({force:true})
    await row.getByRole("button",{name:"撤销访问"}).click({force:true})
    await expect(app.getByText("书房笔记本",{exact:true})).toHaveCount(0)
    await expect(visitors.getByRole("button",{name:"撤销访问"})).toHaveCount(count - 1)
    await command("verify")
    return
  }
  if (mode === "remove") {
    const row = settings.locator('[data-component="settings-server-connection"]').filter({hasText:"办公室电脑"})
    if (await app.getByRole("dialog").getByRole("button",{name:"移除",exact:true}).count() < 2) {
      await panel()
      await row.getByRole("button",{name:"移除",exact:true}).click({force:true})
    }
    await app.getByRole("dialog").getByRole("button",{name:"移除",exact:true}).last().click({force:true})
    await expect(row).toHaveCount(0,{timeout:30000})
    return
  }
}

;(async () => {
  if (!path.basename(path.dirname(root)).startsWith("bean-devices-") || !/^book\d*$/.test(path.basename(root)) || !port) throw Error("Not a test project")
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { noDefaults: true })
  try {
    const app = browser.contexts()[0].pages().find(page => page.url().includes("/index.html"))
    app.setDefaultTimeout(12000)
    await run(app)
  } finally { await browser.close() }
})().catch(error => { console.error(error.message.replace(/#pair=\S+/g, "#pair=…").slice(0,550)); process.exitCode=1 })
