import { OpenCode, withMediaRefs, type MediaRequestOptions } from "@opencode/client/promise"
import { reportOperation } from "@opencode/util/oplog"
import type { ServerConnection } from "@/runtime/server/registry"
import { decode64 } from "@/runtime/persistence/base64"

export function authTokenFromCredentials(input: { password: string }) {
  return btoa(`opencode:${input.password}`)
}

export function authFromToken(token: string | null) {
  const decoded = decode64(token ?? undefined)

  if (!decoded) return
  const separator = decoded.indexOf(":")

  if (separator === -1) return

  return {
    password: decoded.slice(separator + 1),
  }
}

/** `mediaRefs: false` reads stored media as inline bytes, for callers such as export that need self-contained messages. */
export type ServerRequestOptions = MediaRequestOptions

export function createApiForServer(input: { server: ServerConnection.HttpBase; fetch?: typeof globalThis.fetch }) {
  return withMediaRefs(
    OpenCode.make({
      baseUrl: input.server.url,
      fetch: observeFetch(input.fetch ?? globalThis.fetch),
      headers: input.server.password
        ? {
            Authorization: `Basic ${authTokenFromCredentials({
              password: input.server.password,
            })}`,
          }
        : undefined,
    }),
  )
}

/**
 * The server's ranged read of one file, for media elements. They cannot send the Authorization header, and a credential
 * never goes in a DOM URL, so a server that needs a password has none: its media downloads through the API instead.
 */
export function fileStreamUrl(server: ServerConnection.HttpBase, input: { path: string; directory: string }) {
  if (server.password) return

  const url = new URL(
    `api/fs/read/${input.path.split("/").map(encodeURIComponent).join("/")}`,
    server.url.endsWith("/") ? server.url : `${server.url}/`,
  )

  url.searchParams.set("location[directory]", input.directory)

  return url.href
}

export type ServerApi = ReturnType<typeof createApiForServer>

// Records every API call the interface makes, with its status and duration, or the error it failed with. Only the
// method and path are kept — headers and bodies never enter the log, so no credential rides along. The desktop
// renderer installs the sink that writes these; elsewhere `reportOperation` is a no-op.
function observeFetch(fetchImpl: typeof globalThis.fetch): typeof globalThis.fetch {
  const observed = async (resource: URL | RequestInfo, init?: RequestInit) => {
    const url = resource instanceof Request ? resource.url : resource.toString()
    const method = resource instanceof Request ? resource.method : (init?.method ?? "GET")
    const path = new URL(url).pathname
    const started = Date.now()

    try {
      const response = await fetchImpl(resource, init)
      reportOperation({
        category: "api",
        action: "call",
        data: { method, path, status: response.status, durationMs: Date.now() - started },
      })

      return response
    } catch (error) {
      reportOperation({
        category: "api",
        action: "error",
        data: { method, path, error: error instanceof Error ? error.message : String(error) },
      })

      throw error
    }
  }

  // Bun's fetch type carries preconnect; the browser never calls it.
  return Object.assign(observed, { preconnect: () => {} })
}
