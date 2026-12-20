export * as GoogleEndpoint from "./google-endpoint.js"

/** Applies an explicitly selected Google API version without changing the credential's bound address. */
export function versioned(baseURL: unknown, packageName: string | undefined, version: unknown) {
  if (version !== "v1beta" || !["@opencode/ai/providers/google", "@opencode/ai/providers/google/gemini", "@ai-sdk/google"].includes(packageName ?? "")) return baseURL
  if (typeof baseURL !== "string" || !URL.canParse(baseURL)) return baseURL
  const url = new URL(baseURL)
  if (url.hostname === "generativelanguage.googleapis.com" || url.search || url.hash) return baseURL
  const path = url.pathname.replace(/\/+$/, "")
  if (/\/v\d+(?:(?:alpha|beta)\d*)?$/.test(path)) return baseURL
  url.pathname = `${path}/v1beta`
  return url.toString().replace(/\/$/, "")
}
