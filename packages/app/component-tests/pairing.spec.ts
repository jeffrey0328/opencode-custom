import { expect, sourceURL, test } from "../../lab/playwright/test"

const phoneToast = sourceURL(new URL("../src/phone-hub/toast.fixture.ts", import.meta.url))

test("the unpaired phone entry shows an actionable update offer", async ({ mount, page }) => {
  await page.route("**/hub/devices", (route) => route.fulfill({ json: [] }))
  await mount("app-phone-pair--pairing")
  await page.evaluate(async (fixture) => {
    const { offerUpdate } = await import(fixture)

    offerUpdate()
  }, phoneToast)

  await expect(page.getByText("Update ready")).toBeVisible()
  await page.getByRole("button", { name: "Reload", exact: true }).click()
  await expect(page.getByText("Update ready")).toHaveCount(0)
})

test("the connect screen can retry a failed health check after scanning a one-time QR code", async ({ mount }) => {
  const component = await mount("app-connect-to-server--retry-after-scan")
  await component.getByRole("button", { name: "Read fixture QR code" }).click()
  await expect(component.getByRole("alert")).toHaveText(
    "Could not connect. Check the server address and password, then try again.",
  )
  await expect(component.getByLabel("Pairing link", { exact: true })).toHaveValue(
    "https://build.example.test/auth/connect/example",
  )

  await component.getByRole("button", { name: "Connect", exact: true }).click()
  await expect(component.getByRole("status")).toHaveText("Connected to https://build.example.test in this preview.")
})

test("a Keep screen active read that fails offers Try again and keeps the switch enabled", async ({ mount, page }) => {
  // The page reads three more times, 1, 2 and 4 seconds apart, before it shows the failure.
  await page.clock.install()
  const component = await mount("plugins-pairing--screen-setting-fails")
  const toggle = component.getByRole("switch", { name: "Keep screen active", exact: true })
  const error = component.getByRole("alert").filter({ hasText: "Could not update the screen activity setting." })
  const retry = component.getByRole("button", { name: "Try again", exact: true })

  await expect(toggle).toBeDisabled()
  await page.clock.runFor(8_000)
  await expect(error).toBeVisible()
  await expect(toggle).toBeEnabled()
  await expect(toggle).not.toBeChecked()

  await retry.click()
  await expect(error).toHaveCount(0)
  await expect(retry).toHaveCount(0)
  await expect(toggle).toBeEnabled()

  await toggle.focus()
  await toggle.press("Space")
  await expect(toggle).toBeChecked()
  await expect(toggle).toBeEnabled()
})

// The desktop connect-phone page: the QR row and the two switches, then the authorized phones, which can be revoked.
test("the desktop connect-phone page lists the authorized phones below its switches", async ({ mount }) => {
  const component = await mount("plugins-pairing--desktop")

  const order = await component
    .locator('h3, [role="switch"]')
    .evaluateAll((nodes) => nodes.map((node) => (node.tagName === "H3" ? node.textContent?.trim() : "switch")))

  expect(order).toEqual(["switch", "switch", "Authorized phones"])
  await expect(component.getByRole("button", { name: "Invite device", exact: true })).toHaveCount(0)
  await expect(component.getByRole("switch", { name: "Allow phone access", exact: true })).toBeVisible()
  await expect(component.getByRole("switch", { name: "Keep screen active", exact: true })).toBeVisible()
  await expect(component.getByRole("button", { name: "Revoke access", exact: true })).toHaveCount(2)
})

// The desktop servers page's computers section: the authorized computers, renamed and revoked as phones are, plus Invite device.
test("the desktop computers section lists the authorized computers with Invite device, rename and revoke", async ({
  mount,
}) => {
  const component = await mount("plugins-pairing--desktop-computers")

  await expect(component.getByRole("heading", { name: "Authorized computers", exact: true })).toBeVisible()
  await expect(component.getByText("工作室电脑", { exact: true })).toBeVisible()
  await expect(component.getByRole("button", { name: "Invite device", exact: true })).toBeVisible()
  await expect(component.getByRole("button", { name: "Rename", exact: true })).toHaveCount(1)
  await expect(component.getByRole("heading", { name: "Authorized phones", exact: true })).toHaveCount(0)
  await expect(component.getByRole("switch")).toHaveCount(0)

  const revoke = component.getByRole("button", { name: "Revoke access", exact: true })
  await revoke.click()
  await expect(component.getByText("This device will no longer be able to access this computer.")).toBeVisible()
  await component.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(component.getByText("This device will no longer be able to access this computer.")).toHaveCount(0)
})

// The pairing dialog portals outside the mount root, so these locate it from the page.

test("a rate-limited registration shows its own retry guidance, and the retry connects", async ({ mount, page }) => {
  await mount("app-dialog-pair-device--enrollment-rate-limited")
  await expect(page.getByRole("alert")).toHaveText("Registration is rate-limited right now. Try again later.")

  await page.getByRole("button", { name: "Try again", exact: true }).click()
  await expect(page.getByRole("img", { name: "Pairing QR code" })).toBeVisible()
})

test("a revoked credential ends the dialog in its guidance, and Try again meets it again", async ({ mount, page }) => {
  await mount("app-dialog-pair-device--credential-revoked")
  const guidance = "This computer’s device credential was revoked. Ask the relay administrator for a new device code."
  await expect(page.getByRole("alert")).toHaveText(guidance)

  // Only an administrator can replace a revoked credential: the retry runs again and meets the same guidance.
  await page.getByRole("button", { name: "Try again", exact: true }).click()
  await expect(page.getByRole("alert")).toHaveCount(0)
  await expect(page.getByRole("alert")).toHaveText(guidance)
})

test("a relay with open enrollment turned off points at the administrator", async ({ mount, page }) => {
  await mount("app-dialog-pair-device--self-registration-disabled")
  const guidance = "Self-registration is turned off. Ask the relay administrator for a device code."
  await expect(page.getByRole("alert")).toHaveText(guidance)

  // The retry runs again and meets the same governed relay, so the guidance comes back after the loader.
  await page.getByRole("button", { name: "Try again", exact: true }).click()
  await expect(page.getByRole("alert")).toHaveCount(0)
  await expect(page.getByRole("alert")).toHaveText(guidance)
})

test("the settings page names the registration failure beside the remote switch", async ({ mount }) => {
  const component = await mount("plugins-pairing--enrollment-rate-limited")
  const toggle = component.getByRole("switch", { name: "Allow phone access", exact: true })
  await expect(toggle).toBeEnabled()

  await toggle.focus()
  await toggle.press("Space")
  await expect(component.getByRole("alert")).toHaveText("Registration is rate-limited right now. Try again later.")
  await expect(toggle).not.toBeChecked()
})

// The pairing confirmation dialog portals outside the mount root, so these locate it from the page.

test("a pairing request shows the visitor and Approve finishes it", async ({ mount, page }) => {
  await page.clock.install()
  await mount("app-dialog-pair-request--request")
  const dialog = page.getByRole("dialog", { name: "Pairing request", exact: true })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByText("iPhone")).toBeVisible()
  await expect(dialog.getByText("Expires in 1:00")).toBeVisible()

  await dialog.getByRole("button", { name: "Approve" }).click()
  await expect(page.getByRole("dialog", { name: "Pairing request" })).toHaveCount(0)
})

test("Rejecting ends a pairing request without granting access", async ({ mount, page }) => {
  await page.clock.install()
  await mount("app-dialog-pair-request--request")
  const dialog = page.getByRole("dialog", { name: "Pairing request", exact: true })

  await dialog.getByRole("button", { name: "Reject" }).click()
  await expect(page.getByRole("dialog", { name: "Pairing request" })).toHaveCount(0)
})

test("a pairing request nobody answers ends when its approval window runs out", async ({ mount, page }) => {
  await page.clock.install()
  await mount("app-dialog-pair-request--approval-never-answers")
  const dialog = page.getByRole("dialog", { name: "Pairing request", exact: true })
  await expect(dialog).toBeVisible()

  await page.clock.runFor(60_000)
  await expect(page.getByRole("dialog", { name: "Pairing request" })).toHaveCount(0)
})

test("a decision the relay never answers shows the error, and the retry sends it", async ({ mount, page }) => {
  await page.clock.install()
  await mount("app-dialog-pair-request--approval-fails")
  const dialog = page.getByRole("dialog", { name: "Pairing request", exact: true })

  await dialog.getByRole("button", { name: "Approve" }).click()
  await expect(dialog.getByRole("alert")).toHaveText("Could not send the decision to the relay. Try again.")

  await dialog.getByRole("button", { name: "Approve" }).click()
  await expect(page.getByRole("dialog", { name: "Pairing request" })).toHaveCount(0)
})

test("a request without a name shows the fallback label", async ({ mount, page }) => {
  await mount("app-dialog-pair-request--anonymous", { globals: { locale: "zh" } })
  await expect(page.getByText("未知设备")).toBeVisible()
})

test("the pairing request and decision failure are in Chinese", async ({ mount, page }) => {
  await mount("app-dialog-pair-request--approval-fails", { globals: { locale: "zh" } })
  const dialog = page.getByRole("dialog", { name: "配对请求" })
  await expect(dialog.getByText("有设备想要连接这台电脑。请仅在确认是自己发起时同意。")).toBeVisible()
  await expect(dialog.getByRole("button", { name: "拒绝" })).toBeVisible()
  await dialog.getByRole("button", { name: "同意" }).click()
  await expect(dialog.getByRole("alert")).toHaveText("无法将决定发送给中继服务器，请重试。")
})
