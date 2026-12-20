import { expect, test } from "bun:test"
import { GoogleEndpoint } from "../src/google-endpoint"

test("Google version selection preserves explicit paths and other protocols", () => {
  const google = "@opencode/ai/providers/google"
  expect(GoogleEndpoint.versioned("https://proxy.test/antigravity", google, "v1beta")).toBe("https://proxy.test/antigravity/v1beta")
  for (const version of ["v1", "v1beta", "v1alpha", "v1beta2"]) {
    expect(GoogleEndpoint.versioned(`https://proxy.test/antigravity/${version}`, google, "v1beta")).toBe(`https://proxy.test/antigravity/${version}`)
  }
  expect(GoogleEndpoint.versioned("https://proxy.test/antigravity", google, undefined)).toBe("https://proxy.test/antigravity")
  expect(GoogleEndpoint.versioned("https://proxy.test/antigravity", "@opencode/ai/providers/google/interactions", "v1beta")).toBe("https://proxy.test/antigravity")
  expect(GoogleEndpoint.versioned("https://generativelanguage.googleapis.com", google, "v1beta")).toBe("https://generativelanguage.googleapis.com")
})
