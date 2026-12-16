// Iteration driver for the 2.6.1 re-login demo: runs the flow against the dev app + standalone mock backend,
// logs console errors and unhandled requests, and screenshots each stage. Not the recording itself.
//
// Run:  bun drive-demo.ts   (needs the vite dev server on 4444 and mock-backend.ts on 4099)

import { chromium } from "@playwright/test"

const APP = "http://127.0.0.1:4444/e2e/utils/windows-menu.html?server=http://127.0.0.1:4099&locale=zh"
const OUT = "E:/Git_Clone/opencode-custom/.stride/35/connection-relogin/stages"

const browser = await chromium.launch()
const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "zh-CN" })
const page = await context.newPage()

page.on("pageerror", (error) => console.log("PAGEERROR:", error.message, "\n", error.stack))
page.on("console", (message) => {
  if (message.type() === "error") console.log("CONSOLE:", message.text())
})
page.on("response", (response) => {
  if (response.status() >= 400) console.log("HTTP", response.status(), response.url())
})

const shot = async (name: string) => {
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: false })
  console.log("shot:", name)
}

await page.goto(APP)
await page.waitForSelector("text=首页", { timeout: 30_000 })
await page.waitForTimeout(2000)
await shot("01-home")

// Settings, Providers and models tab.
await page.keyboard.press("Control+,")
await page.waitForSelector('[data-testid="settings-screen"]', { timeout: 30_000 })
await page.getByRole("tab", { name: "提供商与模型" }).click()
await shot("02-settings")

// The Acme subscription connection's edit form, which loads the connection's own model list.
await page.getByRole("button", { name: /Acme/ }).first().click()
await page
  .locator(".settings-provider-account-row")
  .filter({ has: page.getByRole("radio", { name: "工作" }) })
  .getByRole("button", { name: "编辑" })
  .click()
await page.waitForFunction(
  () => (document.querySelector('input[aria-label="模型 ID"]') as HTMLInputElement | null)?.value === "demo-model",
  { timeout: 15_000 },
)
await shot("03-edit-form")

// Fetch models: the credential expired, so the failure reports in a toast with 重新登录.
await page.getByRole("button", { name: "获取模型" }).first().click()
await page.waitForSelector('[data-testid^="toast-v2-"]', { timeout: 15_000 })
await shot("04-fetch-failed")

// Re-login: the sign-in dialog runs and completes after a few seconds.
await page.locator('[data-testid^="toast-v2-"]').getByRole("button", { name: "重新登录" }).click()
await page.getByRole("dialog", { name: "重新登录", exact: true }).waitFor({ timeout: 15_000 })
await shot("05-relogin-dialog")

// The handover lands and the retry opens the fetched-model list.
await page.getByRole("dialog", { name: "获取的模型", exact: true }).waitFor({ timeout: 30_000 })
await shot("06-fetched")

// Close everything and confirm the connection list holds one 工作 connection.
await page.keyboard.press("Escape")
await page.keyboard.press("Escape")
await shot("07-done")

await browser.close()
console.log("done")