/** The URL of a plugin's full page: `/plugin/<plugin id>/<page id>`, with both ids URL-encoded. */
export function pageRoutePath(plugin: string, page: string) {
  return `/plugin/${encodeURIComponent(plugin)}/${encodeURIComponent(page)}`
}

/** The decoded ids of a `/plugin/<plugin>/<page>` route, from its path segments; undefined for any other route. */
export function parsePageRoute(parts: readonly string[]): { plugin: string; page: string } | undefined {
  if (parts[0] !== "plugin" || !parts[1] || !parts[2]) return

  return { plugin: decodeSegment(parts[1]), page: decodeSegment(parts[2]) }
}

// A malformed escape keeps its raw text: no plugin or page is named that way, so the page shows as unavailable.
function decodeSegment(segment: string) {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}
