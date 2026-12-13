import { randomBytes } from "node:crypto"
import { createServer, request } from "node:http"
import https from "node:https"
import { once } from "node:events"
import { Predicate } from "effect"

/** The existing SDK talks to a short-lived loopback endpoint. Only main sends the relay cookie. */
export async function desktopBridge(options: {
  entry: string
  read: () => string
  allowed: (id: string) => boolean
  signal: AbortSignal
}) {
  const entry = new URL(options.entry)
  const send = entry.protocol === "https:" ? https.request : request
  const password = randomBytes(32).toString("base64url")
  const authorization = `Basic ${Buffer.from(`opencode:${password}`).toString("base64")}`

  const server = createServer((incoming, outgoing) => {
    const fail = (status: number) => {
      if (outgoing.headersSent) return outgoing.destroy()
      outgoing.writeHead(status).end()
    }

    const origin = incoming.headers.origin
    const dev = process.env.ELECTRON_RENDERER_URL

    if (origin && origin !== "oc://renderer" && (!dev || origin !== new URL(dev).origin)) return fail(403)

    if (origin) outgoing.setHeader("access-control-allow-origin", origin)
    outgoing.setHeader("cache-control", "no-store")

    if (incoming.method === "OPTIONS") {
      outgoing.setHeader("access-control-allow-methods", "GET, HEAD, POST, PUT, PATCH, DELETE")
      outgoing.setHeader(
        "access-control-allow-headers",
        incoming.headers["access-control-request-headers"] ?? "authorization",
      )
      outgoing.writeHead(204).end()

      return
    }

    if (incoming.headers.authorization !== authorization) return fail(401)
    const url = URL.parse(incoming.url ?? "", "http://localhost")
    const match = url && /^\/([a-f0-9-]+)(\/api\/.*)$/.exec(url.pathname)

    if (!url || !match || !options.allowed(match[1])) return fail(403)
    const cookie = options.read()

    if (!cookie) return fail(403)
    const target = new URL(`hub/d/${match[1]}${match[2]}${url.search}`, entry)

    const headers = Object.fromEntries(
      [
        "accept",
        "content-type",
        "if-none-match",
        "x-opencode-ticket",
        "x-opencode-directory",
        "x-opencode-workspace",
      ].flatMap((key) => (incoming.headers[key] ? [[key, incoming.headers[key]]] : [])),
    )

    const upstream = send(
      target,
      {
        method: incoming.method,
        headers: { ...headers, cookie, origin: entry.origin },
        signal: options.signal,
      },
      (response) => {
        const status = response.statusCode ?? 502

        if (status >= 300 && status < 400 && status !== 304) {
          response.destroy()

          return fail(502)
        }

        upstream.setTimeout(0)
        outgoing.setHeader("access-control-expose-headers", "etag, x-next-cursor, retry-after")

        for (const key of ["content-type", "etag", "x-next-cursor", "retry-after"]) {
          const value = response.headers[key]

          if (value) outgoing.setHeader(key, value)
        }

        outgoing.writeHead(status)
        outgoing.flushHeaders()
        response.on("error", () => outgoing.destroy())
        response.pipe(outgoing)
      },
    )

    upstream.setTimeout(35_000, () => upstream.destroy())
    upstream.on("error", () => fail(503))
    outgoing.on("close", () => upstream.destroy())
    incoming.on("error", () => upstream.destroy())
    incoming.pipe(upstream)
  })

  options.signal.throwIfAborted()
  server.listen(0, "127.0.0.1")
  options.signal.addEventListener(
    "abort",
    () => {
      server.close()
      server.closeAllConnections()
    },
    { once: true },
  )
  await once(server, "listening", { signal: options.signal })
  const address = server.address()

  if (!address || Predicate.isString(address)) throw new Error("Local bridge unavailable")

  return { url: `http://127.0.0.1:${address.port}`, password }
}
