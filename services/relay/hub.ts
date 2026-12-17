import type { ServerWebSocket } from "bun"
import { directory } from "./store"

type Device = ServerWebSocket<{ device: string }>
type Pending = {
  socket: Device
  phone: string
  receive: (frame: Frame) => void
  stop: (status: number) => void
}
type Frame =
  | { type: "head"; id: string; status: number; headers: Record<string, string> }
  | { type: "chunk"; id: string; data: string }
  | { type: "end" | "error"; id: string }

function failure(status: number) {
  return Response.json(
    { error: status === 503 ? "设备不在线" : status === 403 ? "没有访问权限" : "连接失败" },
    { status },
  )
}

/** A refusal the caller can tell apart from the others, by `error` code. */
function refusal(status: number, error: string, headers?: Record<string, string>) {
  return Response.json({ error }, { status, headers })
}

const HOUR = 3_600_000

function filter(headers: Headers, keys: string[]) {
  return Object.fromEntries([...headers].filter(([key]) => keys.includes(key)))
}

export function hub(options: {
  base: URL
  db: ReturnType<typeof directory>
  port: number
  /** Open self-registration is on unless RELAY_OPEN_ENROLL turns it off; manual CLI enrollment always stays. */
  openEnroll?: boolean
  /** Enrollment attempts one source IP may make per hour. */
  enrollPerHour?: number
  /** Devices one source IP may hold. */
  maxDevicesPerIp?: number
  /** Requests one device may hold forwarded at once; its single socket already caps concurrent connections. */
  maxForwardsPerDevice?: number
  /** How often the hub re-reads the device table so a governance revoke drops the live connection. */
  reconcileMs?: number
}) {
  const sockets = new Map<string, Device>()
  const pending = new Map<string, Pending>()
  const db = options.db
  const base = options.base
  const openEnroll = options.openEnroll ?? true
  const enrollPerHour = options.enrollPerHour ?? 5
  const maxDevicesPerIp = options.maxDevicesPerIp ?? 5
  const maxForwardsPerDevice = options.maxForwardsPerDevice ?? 16
  const reconcileMs = options.reconcileMs ?? 5_000
  const secure = base.protocol === "https:"
  const cookie = secure ? "__Secure-oc_phone" : "oc_phone"
  if (!base.pathname.endsWith("/") || (!secure && !["127.0.0.1", "localhost"].includes(base.hostname))) {
    throw new Error("Use an HTTPS base URL with a trailing slash")
  }

  // Enrollment limiting lives in this process: a restart clears the windows, which still blunts one-IP abuse.
  const enrolls = new Map<string, number[]>()
  const forwards = new Map<string, number>()

  /** Drop a revoked device: its forwarded requests fail and its live socket closes with a code the device treats as final. */
  function drop(device: string) {
    for (const job of pending.values()) if (job.socket.data.device === device) job.stop(403)
    sockets.get(device)?.close(4001, "Device revoked")
  }

  const reconcile = setInterval(() => {
    if (!db.isOpen() || sockets.size === 0) return
    const live = db.deviceIDs()
    for (const device of [...sockets.keys()]) if (!live.has(device)) drop(device)
  }, reconcileMs)
  reconcile.unref()

  function forward(socket: Device, phone: string, req: Request, path: string, body: string, web = false) {
    const device = socket.data.device
    const active = forwards.get(device) ?? 0
    if (active >= maxForwardsPerDevice) return Promise.resolve(refusal(429, "forward-limit"))
    forwards.set(device, active + 1)
    const id = crypto.randomUUID()
    const response = Promise.withResolvers<Response>()
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const timeout = setTimeout(() => stop(504), 30_000)
        const abort = () => stop(499)
        function stop(status: number) {
          if (!pending.delete(id)) return
          forwards.set(device, Math.max(0, (forwards.get(device) ?? 1) - 1))
          clearTimeout(timeout)
          req.signal.removeEventListener("abort", abort)
          if (status === 200) return controller.close()
          socket.send(JSON.stringify({ type: "cancel", id }))
          response.resolve(failure(status))
          if (status === 499) return
          if (status === 403 || !head) return controller.close()
          controller.error(new Error("Relay closed"))
        }
        pending.set(id, {
          socket,
          phone,
          stop,
          receive(frame) {
            if (frame.type === "end") return stop(head ? 200 : 502)
            if (frame.type === "error") return stop(502)
            if (frame.type === "head" && !head) {
              if (!Number.isInteger(frame.status) || frame.status < 200 || frame.status > 599) return stop(502)
              const headers = new Headers(
                filter(
                  new Headers(frame.headers),
                  // The web bundle keeps its cache-control and the device's non-sandbox CSP so the SPA
                  // can run scripts; API responses stay no-store and sandboxed so they cannot be embedded.
                  web
                    ? ["content-type", "cache-control", "etag", "content-security-policy", "x-content-type-options"]
                    : ["content-type", "retry-after", "etag", "x-next-cursor"],
                ),
              )
              headers.set("x-content-type-options", "nosniff")
              if (web) {
                headers.set("cache-control", headers.get("cache-control") ?? "no-cache")
              } else {
                headers.set("cache-control", "no-store")
                headers.set("content-security-policy", "default-src 'none'; sandbox")
              }
              const empty = [204, 205, 304].includes(frame.status) || req.method === "HEAD"
              response.resolve(new Response(empty ? null : stream, { status: frame.status, headers }))
              head = true
              if (headers.get("content-type")?.startsWith("text/event-stream")) clearTimeout(timeout)
              return
            }
            if (frame.type !== "chunk" || !head || typeof frame.data !== "string") return stop(502)
            if ((controller.desiredSize ?? 0) < -256) return stop(502)
            controller.enqueue(Buffer.from(frame.data, "base64"))
          },
        })
        let head = false
        if (req.signal.aborted) return abort()
        req.signal.addEventListener("abort", abort, { once: true })
        const headers = filter(req.headers, [
          "accept",
          "content-type",
          "if-none-match",
          "x-opencode-ticket",
          "x-opencode-directory",
          "x-opencode-workspace",
        ])
        if (socket.send(JSON.stringify({ type: "request", id, method: req.method, path, headers, body })) === 0)
          stop(503)
      },
      cancel: () => pending.get(id)?.stop(499),
    })
    return response.promise
  }

  return Bun.serve({
    hostname: "127.0.0.1",
    port: options.port,
    maxRequestBodySize: 24 * 1024 * 1024,
    idleTimeout: 45,
    async fetch(req, server) {
      const url = new URL(req.url)
      const origin = req.headers.get("origin")
      if (origin && origin !== base.origin) return failure(403)
      if (url.pathname === "/hub/connect") {
        const auth = req.headers.get("authorization")
        const device = auth?.startsWith("Bearer ") && db.identify(auth.slice(7))
        if (!device || origin) return failure(403)
        if (server.upgrade(req, { data: { device } })) return
        return failure(400)
      }
      // Open self-registration, called by a desktop with no credential yet: no auth, no Origin requirement, but
      // limited per source IP and switchable off with RELAY_OPEN_ENROLL. The code is returned once, in plaintext.
      if (url.pathname === "/hub/enroll" && req.method === "POST") {
        if (!openEnroll) return refusal(403, "enroll-disabled")
        const ip = server.requestIP(req)?.address ?? "unknown"
        const now = Date.now()
        const recent = (enrolls.get(ip) ?? []).filter((at) => now - at < HOUR)
        if (recent.length >= enrollPerHour) {
          const retryAfter = Math.max(1, Math.ceil((HOUR - (now - recent[0])) / 1000))
          return refusal(429, "rate-limited", { "retry-after": String(retryAfter) })
        }
        recent.push(now)
        enrolls.set(ip, recent)
        if (db.deviceCount(ip) >= maxDevicesPerIp) return refusal(403, "device-limit")
        const input = await req.json().catch(() => null)
        if (!input || typeof input !== "object" || !("name" in input) || typeof input.name !== "string")
          return refusal(403, "invalid-name")
        return Response.json({ code: db.enroll(input.name.slice(0, 120) || "device", ip) })
      }
      if (!["GET", "HEAD"].includes(req.method) && origin !== base.origin) return failure(403)
      // The phone web UI (base /blackbean/) is a static SPA, so any online device can serve its cached
      // bundle. With no device online the hub reports 503 and nginx falls back to its static copy.
      if (url.pathname === "/blackbean" || url.pathname.startsWith("/blackbean/")) {
        const device = [...sockets.keys()][0]
        const socket = device === undefined ? undefined : sockets.get(device)
        if (!socket) return failure(503)
        server.timeout(req, 0)
        return forward(socket, "", req, url.pathname + url.search, "", true)
      }
      const phone = new Bun.CookieMap(req.headers.get("cookie") ?? "").get(cookie) ?? ""
      if (url.pathname === "/hub/pair" && req.method === "POST") {
        const input = await req.json().catch(() => null)
        if (!input || typeof input !== "object" || !("code" in input) || typeof input.code !== "string")
          return failure(403)
        const key = db.redeem(input.code, phone, {
          name: "name" in input && typeof input.name === "string" ? input.name : undefined,
          kind: "kind" in input && typeof input.kind === "string" ? input.kind : undefined,
        })
        if (!key) return failure(403)
        return new Response(null, {
          status: 204,
          headers: {
            "set-cookie": `${cookie}=${key}; Path=${base.pathname}hub/; Max-Age=31536000; HttpOnly; SameSite=Strict${secure ? "; Secure" : ""}`,
          },
        })
      }
      if (url.pathname === "/hub/devices" && req.method === "GET") {
        return Response.json(
          db.list(phone).map((row) => ({ ...row, online: sockets.has(row.id) })),
          {
            headers: { "cache-control": "no-store" },
          },
        )
      }
      const route = /^\/hub\/(devices|d)\/([a-f0-9-]+)(\/(?:api|blackbean)\/.*)?$/.exec(url.pathname)
      if (!route || !phone) return failure(403)
      const device = route[2]
      if (!db.allowed(phone, device)) return failure(403)
      if (route[1] === "devices" && !route[3] && req.method === "DELETE") {
        db.revoke(phone, device)
        for (const job of pending.values()) {
          if (job.socket.data.device === device && job.phone === phone) job.stop(403)
        }
        return new Response(null, { status: 204 })
      }
      if (route[1] !== "d" || !route[3]) return failure(404)
      const body = Buffer.from(await req.arrayBuffer()).toString("base64")
      if (!db.allowed(phone, device)) return failure(403)
      const socket = sockets.get(device)
      if (!socket) return failure(503)
      server.timeout(req, 0)
      return forward(socket, phone, req, route[3] + url.search, body, route[3].startsWith("/blackbean/"))
    },
    websocket: {
      data: {} as { device: string },
      idleTimeout: 40,
      sendPings: true,
      maxPayloadLength: 128 * 1024,
      open(socket) {
        sockets.get(socket.data.device)?.close(1000, "Reconnected")
        sockets.set(socket.data.device, socket)
      },
      message(socket, message) {
        if (sockets.get(socket.data.device) !== socket) return
        try {
          const frame = JSON.parse(message.toString())
          if (frame.type === "pair") {
            const url = new URL(base)
            url.hash = `pair=${db.invite(socket.data.device)}`
            socket.send(JSON.stringify({ type: "pair", url: url.href }))
            return
          }
          if (frame.type === "visitors" && typeof frame.id === "string") {
            socket.send(JSON.stringify({ type: "visitors", id: frame.id, visitors: db.visitors(socket.data.device) }))
            return
          }
          if (frame.type === "revoke-visitor" && typeof frame.id === "string" && typeof frame.visitor === "string") {
            const device = socket.data.device
            const removed = db.revokeVisitor(device, frame.visitor)
            if (removed) {
              for (const job of pending.values()) {
                if (job.socket.data.device === device && db.visitorID(job.phone) === frame.visitor) job.stop(403)
              }
            }
            socket.send(JSON.stringify({ type: "revoke-visitor", id: frame.id, removed }))
            return
          }
          const job = pending.get(frame.id)
          if (job?.socket === socket) job.receive(frame)
        } catch {
          socket.close(1003, "Invalid frame")
        }
      },
      close(socket) {
        if (sockets.get(socket.data.device) === socket) sockets.delete(socket.data.device)
        for (const job of pending.values()) if (job.socket === socket) job.stop(503)
      },
    },
  })
}

if (import.meta.main) {
  const db = directory(process.env.RELAY_DB ?? "relay.sqlite")
  const [command, argument] = process.argv.slice(2)
  const limit = (value: string | undefined, fallback: number) => {
    const parsed = Number(value)
    return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback
  }
  if (command === "enroll" && argument) {
    console.log(db.enroll(argument))
    db.close()
  } else if (command === "devices") {
    for (const device of db.listDevices()) console.log(`${device.id}\t${device.name}`)
    db.close()
  } else if (command === "revoke" && argument) {
    console.log(db.revokeDevice(argument) ? `已吊销设备 ${argument}` : `未找到设备 ${argument}`)
    db.close()
  } else {
    hub({
      db,
      base: new URL(process.env.RELAY_BASE ?? "http://localhost:4088/"),
      port: Number(process.env.PORT ?? 4088),
      openEnroll: process.env.RELAY_OPEN_ENROLL !== "false",
      enrollPerHour: limit(process.env.RELAY_ENROLL_PER_HOUR, 5),
      maxDevicesPerIp: limit(process.env.RELAY_MAX_DEVICES_PER_IP, 5),
      maxForwardsPerDevice: limit(process.env.RELAY_MAX_FORWARDS_PER_DEVICE, 16),
    })
  }
}
