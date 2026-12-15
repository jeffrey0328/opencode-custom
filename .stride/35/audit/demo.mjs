import { chromium } from "file:///D:/ProductDev/opencode-custom/node_modules/.bun/@playwright+test@1.60.0/node_modules/@playwright/test/index.mjs"
import { installOverlay, say, press, glide, type, sleep } from "file:///C:/Users/Administrator/.config/opencode/skills/jeffrey-agent-toolbox-skill/scripts/demo_overlay.mjs"

const started = Date.now()
const stamp = (text) => console.log(`T+${((Date.now() - started) / 1000).toFixed(1)}s ${text}`)
const browser = await chromium.connectOverCDP("http://127.0.0.1:9555", { noDefaults: true })
const pages = browser.contexts().flatMap((c) => c.pages())
const page = pages.find((p) => p.url().includes("localhost")) ?? pages[0]
await page.setViewportSize({ width: 1286, height: 852 })
await installOverlay(page)
const css = (s) => page.locator(s).first()
const row = (text) => page.locator(".conversation-row").filter({ hasText: text }).first()
const backHome = async () => {
  await page.keyboard.press("Escape")
  await page.keyboard.press("Escape")
  await css('[aria-label="首页"]').click()
  await page.waitForTimeout(500)
  const input = css('[data-component="composer-editor"]')
  await input.click()
  await page.keyboard.press("Control+a")
  await page.keyboard.press("Backspace")
}

await page.reload({ waitUntil: "domcontentloaded" })
await page.waitForTimeout(1500)
if (!(await page.locator('[aria-label="首页"]').isVisible())) {
  await page.locator('[aria-label="切换侧边栏"]').filter({ visible: true }).first().click()
  await page.waitForTimeout(800)
}
await page.locator('[aria-label="首页"]').waitFor({ state: "visible", timeout: 60000 })
await sleep(1200)
await backHome()
await say(page, "统一后的首页")
await sleep(3500)

await say(page, "模型选择器：提供商、中文档位与模型能力")
await press(page, css('[data-action="composer-model"]'))
await page.locator(".model-dialog button").filter({ hasText: "Google" }).first().waitFor()
await press(page, page.locator(".model-dialog button").filter({ hasText: "Google" }).first())
await page.locator('.model-dialog [data-slot="model-dialog-name"]').first().waitFor()
await sleep(2200)
stamp("model picker")
await page.keyboard.press("Escape")
await page.waitForTimeout(300)
await page.keyboard.press("Escape")
await page.locator(".model-dialog").waitFor({ state: "hidden", timeout: 10000 })
await page.waitForTimeout(400)

await say(page, "添加提供商：在设置页内填写名称和 API 密钥")
try {
  await css(".conversation-footer button").click()
  await page.getByRole("menuitem", { name: "设置", exact: true }).click()
  await page.getByText("提供商与模型", { exact: true }).first().click()
  await page.getByRole("button", { name: "添加提供商", exact: true }).click()
  await page.locator(".settings-provider-row").filter({ hasText: "Anthropic" }).locator("button").click()
  await page.waitForTimeout(1000)
  await sleep(2600)
  stamp("preset form")
  await page.getByRole("button", { name: "自定义", exact: true }).click()
  await page.waitForTimeout(600)
  await sleep(2200)
  await page.keyboard.press("Escape")
  await page.keyboard.press("Escape")
  await page.waitForTimeout(600)
} catch (e) {
  stamp("settings skipped: " + e.message.split("\n")[0])
  await page.keyboard.press("Escape")
  await page.keyboard.press("Escape")
}

await say(page, "问题卡与权限卡：一次展开一张，另一张仍保留")
try {
  await row("问题与权限").click()
  await page.waitForTimeout(1200)
  await sleep(2600)
  await css('[data-slot="permission-new-collapsed-title"]').click()
  await page.waitForTimeout(800)
  await sleep(2600)
  await css('[data-slot="question-collapsed-title"]').click()
  await page.waitForTimeout(600)
  await sleep(1300)
  stamp("request cards")
} catch (e) {
  stamp("cards skipped: " + e.message.split("\n")[0])
}

await say(page, "工作区：在当前标签内切换网页工具")
const toggle = page.getByRole("button", { name: "切换工作区", exact: true })
if ((await toggle.getAttribute("aria-pressed")) !== "true") await toggle.click()
await page.waitForTimeout(700)
const switchButton = page.getByRole("button", { name: /^切换工作区工具：/ }).first()
if (await switchButton.count()) {
  await switchButton.click()
  await page.getByRole("menuitemcheckbox", { name: "网页", exact: true }).click()
  await page.waitForTimeout(900)
}
await sleep(1600)
const address = page.getByRole("textbox", { name: "网页地址", exact: true }).first()
if (await address.count()) {
  await address.click()
  await address.fill("https://example.com")
  await page.keyboard.press("Enter")
  await page.waitForTimeout(1800)
}
await sleep(2600)
stamp("browser")

await backHome()
await say(page, "首页：项目、输入框与最近对话")
await sleep(3500)
stamp("done")
await browser.close()
