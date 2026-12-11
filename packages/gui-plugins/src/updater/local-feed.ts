import { randomBytes } from "node:crypto"
import { once } from "node:events"
import { open } from "node:fs/promises"
import { createServer } from "node:http"
import { join } from "node:path"
import { pipeline } from "node:stream/promises"

/** Feature releases are plain `2.4.6`; `publish:local` dev builds add `-local.<stamp>`. Both read the local update channel files. */
export const localUpdateVersion = /^\d+\.\d+\.\d+(?:-local\.\d+)?$/

/** A self-hosted feed must be https; anything else falls through to the next channel. The trailing slash keeps manifest resolution inside the app's path. */
export const parseRemoteFeed = (value: string) => {
  const url = URL.parse(value.trim())

  if (url?.protocol !== "https:") return undefined

  return url.href.endsWith("/") ? url.href : `${url.href}/`
}

/** Adapts the local release files to the updater's HTTP provider without an external service. */
export async function serveLocalUpdates(directory: string, signal: AbortSignal) {
  const host = "127.0.0.1"
  const prefix = `/${randomBytes(24).toString("hex")}/`

  const server = createServer((request, response) => {
    const path = (request.url ?? "").split("?", 1)[0] ?? ""
    const file = path.slice(prefix.length)

    if (
      request.method !== "GET" ||
      !path.startsWith(prefix) ||
      (file !== "latest.yml" && !/^opencode-local-\d+\.\d+\.\d+-local\.\d+\.exe$/.test(file))
    ) {
      response.writeHead(404).end()

      return
    }

    void open(join(directory, file), "r")
      .then(async (handle) => {
        try {
          const info = await handle.stat()

          if (!info.isFile()) {
            response.writeHead(404).end()

            return
          }

          response.writeHead(200, {
            "Cache-Control": "no-store",
            "Content-Length": info.size,
            "Content-Type": file === "latest.yml" ? "text/yaml" : "application/octet-stream",
          })
          await pipeline(handle.createReadStream({ autoClose: false }), response)
        } finally {
          await handle.close()
        }
      })
      .catch(() => {
        if (!response.headersSent) response.writeHead(404).end()
        else response.destroy()
      })
  })

  signal.throwIfAborted()
  server.listen(0, host)

  const close = () => {
    server.close()
    server.closeAllConnections()
  }

  try {
    await once(server, "listening", { signal })
    signal.throwIfAborted()
    const address = server.address()

    if (!(address instanceof Object)) throw new Error("Local update feed has no TCP address")

    signal.addEventListener("abort", close, { once: true })
    server.unref()

    return `http://${host}:${address.port}${prefix}`
  } catch (error) {
    close()
    throw error
  }
}
