const path = require("node:path")
const fs = require("node:fs")
const { execFileSync } = require("node:child_process")
const { createRequire } = require("node:module")
const { chromium, expect } = createRequire(path.resolve(__dirname, "../../packages/app/package.json"))("@playwright/test")

const root = process.argv[2]
if (!root || !path.isAbsolute(root) || !fs.existsSync(path.join(root, "project", "opencode.json"))) {
  throw Error("Provide the absolute root created by send-check-launch.ps1")
}
const command = "$p=(Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort 6468 -State Listen).OwningProcess;(Get-CimInstance Win32_Process -Filter \"ProcessId=$p\").CommandLine"
const owner = execFileSync("powershell.exe", ["-NoProfile", "-Command", command], { encoding: "utf8" })
if (!owner.toLowerCase().replaceAll("/", "\\").includes(path.resolve(root).toLowerCase())) throw Error("CDP is not the requested isolated root")

;(async () => {
  const service = JSON.parse(fs.readFileSync(path.join(root, "desktop", "opencode", "service-local.json"), "utf8"))
  const endpoint = new URL(service.url)
  if (!["127.0.0.1", "localhost"].includes(endpoint.hostname)) throw Error("Backend is not loopback")
  const models = new URL("/api/model", endpoint)
  models.searchParams.set("location[directory]", path.join(root, "project"))
  const headers = service.password ? { authorization: `Basic ${Buffer.from(`opencode:${service.password}`).toString("base64")}` } : {}
  await expect.poll(async () => {
    const response = await fetch(models, { headers })
    if (!response.ok) return []
    return (await response.json()).data.map((item) => `${item.providerID}/${item.id}`)
  }, { timeout: 60000, message: "The location must expose exactly one local test model" }).toEqual(["local-test/local-test"])

  const browser = await chromium.connectOverCDP("http://127.0.0.1:6468", { noDefaults: true })
  try {
    const context = browser.contexts()[0]
    const app = context.pages().find((page) => page.url().startsWith("http://127.0.0.1:6470/") && page.url().includes("index.html"))
    if (!app) throw Error("No isolated renderer on port 6470")
    // Open the seeded session in the isolated UI before running this script.
    await expect(app.getByText("可以选择页面元素，添加批注后带回对话。")).toBeVisible({ timeout: 30000 })
    const side = app.getByRole("button", { name: /^(切换审查|Toggle review)$/ }).first()
    if ((await side.getAttribute("aria-expanded")) !== "true") await side.click()
    await app.getByRole("navigation", { name: /^(工作区工具|Workspace tools)$/ }).getByRole("button", { name: /^(网页|Browser)$/ }).click()
    const address = app.getByRole("combobox", { name: /^(浏览器地址|Browser address)$/ })
    await address.fill("http://127.0.0.1:6469/")
    await address.press("Enter")
    await expect.poll(() => context.pages().some((page) => page.url() === "http://127.0.0.1:6469/"), { timeout: 30000 }).toBe(true)
    await app.getByRole("button", { name: /^(页面加入对话|Add page to session)$/ }).click()
    const cards = app.locator('[data-slot="composer-attachments-scroll"] > div')
    await expect(cards).toHaveCount(1)
    await address.fill("http://127.0.0.1:6469/next")
    await address.press("Enter")
    await expect.poll(() => context.pages().some((page) => page.url() === "http://127.0.0.1:6469/next"), { timeout: 30000 }).toBe(true)
    await app.getByRole("button", { name: /^(浏览器选项|Browser options)$/ }).click()
    await app.getByRole("menuitem", { name: /^(添加页面批注|Add page comment)$/ }).click()
    const comment = app.locator('[data-slot="browser-comment-editor"] textarea')
    await comment.fill("REMOVED_ANNOTATION_32")
    await comment.press("Enter")
    await expect(cards).toHaveCount(2)
    const remove = cards.nth(1).getByRole("button", { name: /^(移除附件|Remove attachment)$/ })
    await remove.click()
    await expect(cards).toHaveCount(1)
    const draft = app.getByRole("textbox", { name: /^(提示词|Prompt)$/ })
    await draft.fill("SEND_CHECK_32 请查看保留的网页")
    const log = path.join(root, "model-requests.jsonl")
    if (fs.existsSync(log)) throw Error("Unexpected earlier model request; use a fresh root")
    await app.getByRole("button", { name: /^(发送|Send)$/ }).click()
    await expect.poll(() => fs.existsSync(log) && fs.readFileSync(log, "utf8").trim().length > 0, { timeout: 60000 }).toBeTruthy()
    const requests = fs.readFileSync(log, "utf8").trim().split("\n").map(JSON.parse)
    const last = requests.at(-1)
    if (last.model !== "local-test") throw Error("The request used a different model")
    const user = last.messages.filter((message) => message.role === "user").map((message) => typeof message.content === "string" ? message.content : JSON.stringify(message.content)).join("\n")
    if (!user.includes("SEND_CHECK_32 请查看保留的网页") || !user.includes("http://127.0.0.1:6469/") || !user.includes("网页批注示例")) throw Error(`Missing prompt or page reference: ${user}`)
    if (user.includes("REMOVED_ANNOTATION_32") || user.includes("http://127.0.0.1:6469/next")) throw Error(`Removed annotation is present: ${user}`)
    fs.writeFileSync(path.join(root, "send-check-result.json"), JSON.stringify({ passed: true, model: last.model, user }, null, 2))
    console.log(`PASS: local model received the page reference and prompt, without the removed annotation. ${path.join(root, "send-check-result.json")}`)
  } finally {
    await browser.close()
  }
})().catch((error) => { console.error(error); process.exitCode = 1 })
