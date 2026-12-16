import { expect, test } from "../../lab/playwright/test"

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

// The desktop Devices page stacks the visitors list above the connect-phone group, and its switches last.
test("the desktop Devices page orders the visitors, connect-phone and switch blocks", async ({ mount }) => {
  const component = await mount("plugins-pairing--desktop")

  const order = await component
    .locator('h3, [role="switch"]')
    .evaluateAll((nodes) => nodes.map((node) => (node.tagName === "H3" ? node.textContent?.trim() : "switch")))

  expect(order).toEqual(["Devices with access to this computer", "Connect phone", "switch", "switch"])
  await expect(component.getByRole("button", { name: "Invite device", exact: true })).toBeVisible()
  await expect(component.getByRole("switch", { name: "Allow phone access", exact: true })).toBeVisible()
  await expect(component.getByRole("switch", { name: "Keep screen active", exact: true })).toBeVisible()
  await expect(component.getByRole("button", { name: "Revoke access", exact: true })).toHaveCount(2)
})

// The pairing dialog portals outside the mount root, so these locate it from the page.

test("a rate-limited registration shows its own retry guidance, and the retry connects", async ({ mount, page }) => {
  await mount("app-dialog-pair-device--enrollment-rate-limited")
  await expect(page.getByRole("alert")).toHaveText("Registration is rate-limited right now. Try again later.")

  await page.getByRole("button", { name: "Try again", exact: true }).click()
  await expect(page.getByRole("img", { name: "Pairing QR code" })).toBeVisible()
})

test("a revoked credential ends the dialog in its guidance, and Try again registers anew", async ({ mount, page }) => {
  await mount("app-dialog-pair-device--credential-revoked")
  await expect(page.getByRole("alert")).toHaveText(
    "This computer’s device credential was revoked. Try again to register it anew.",
  )

  await page.getByRole("button", { name: "Try again", exact: true }).click()
  await expect(page.getByRole("img", { name: "Pairing QR code" })).toBeVisible()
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
