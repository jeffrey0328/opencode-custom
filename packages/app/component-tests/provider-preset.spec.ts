import { expect, test } from "../../lab/playwright/test"

test("OpenAI preset offers Sign in with ChatGPT and API key, and Back cancels the sign-in it started", async ({
  page,
  mount,
}) => {
  await mount("app-settings-preset-provider--login-and-key")

  await expect(page.getByRole("button", { name: "Sign in with ChatGPT", exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "API key", exact: true })).toBeVisible()
  await expect(page.getByText("Other sign-in methods", { exact: true })).toBeVisible()
  await expect(page.getByText("Codex browser (legacy)", { exact: true })).toBeVisible()

  await page.getByRole("button", { name: "Sign in with ChatGPT", exact: true }).click()
  await expect(page.getByText("Waiting for authorization", { exact: true })).toBeVisible()

  await page.getByRole("button", { name: "OpenAI", exact: true }).click()
  await expect(page.getByRole("button", { name: "Sign in with ChatGPT", exact: true })).toBeVisible()
  await expect(page.getByText("Waiting for authorization", { exact: true })).toHaveCount(0)
  await expect(page.getByRole("alert")).toHaveCount(0)
  await expect
    .poll(() => page.getByTestId("preset-oauth-cancelled").textContent())
    .toContain("/api/integration/openai/connect/oauth/con_lab_1")
})

test("choosing API key opens the preset form, and Cancel returns to the method choices", async ({ page, mount }) => {
  await mount("app-settings-preset-provider--login-and-key")
  await page.getByRole("button", { name: "API key", exact: true }).click()

  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("OpenAI")
  await expect(page.getByLabel("API key", { exact: true })).toBeVisible()
  await expect(page.getByText("Choose how to connect OpenAI.", { exact: true })).toHaveCount(0)

  await page.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(page.getByRole("button", { name: "Sign in with ChatGPT", exact: true })).toBeVisible()
})

test("completing a sign-in reports the connected provider", async ({ page, mount }) => {
  await mount("app-settings-preset-provider--complete-sign-in")
  await page.getByRole("button", { name: "Sign in with ChatGPT", exact: true }).click()

  await expect.poll(() => page.getByTestId("preset-events").textContent()).toBe("connected:openai")
})

test("a login-only provider starts its sign-in directly and Back leaves the flow", async ({ page, mount }) => {
  await mount("app-settings-preset-provider--login-only")
  await expect(page.getByText("Waiting for authorization", { exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "API key", exact: true })).toHaveCount(0)

  await page.getByRole("button", { name: "GitHub Copilot", exact: true }).click()
  await expect.poll(() => page.getByTestId("preset-events").textContent()).toBe("cancelled")
  await expect
    .poll(() => page.getByTestId("preset-oauth-cancelled").textContent())
    .toContain("/api/integration/github-copilot/connect/oauth/con_lab_1")
})

test("an API-key-only preset opens its key form directly", async ({ page, mount }) => {
  await mount("app-settings-preset-provider--key-only")

  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("OpenRouter")
  await expect(page.getByLabel("API key", { exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "Sign in with ChatGPT", exact: true })).toHaveCount(0)
})

test("Google preset merges Google AI Ultra sign-in and environment variable connection", async ({ page, mount }) => {
  await mount("app-settings-preset-provider--google-merged")

  await expect(page.getByRole("button", { name: "Sign in with Google (AI Ultra)", exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "API key", exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "Connect via environment variable", exact: true })).toBeVisible()

  await page.getByRole("button", { name: "Connect via environment variable", exact: true }).click()
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Google")
  await expect(page.getByLabel("Environment variable", { exact: true })).toHaveValue("GEMINI_API_KEY")
  await expect(page.getByLabel("API key", { exact: true })).toHaveCount(0)

  await page.getByRole("button", { name: "Cancel", exact: true }).click()
  await page.getByRole("button", { name: "Sign in with Google (AI Ultra)", exact: true }).click()
  await expect.poll(() => page.getByTestId("preset-events").textContent()).toBe("connected:google-ai-plan")
})
