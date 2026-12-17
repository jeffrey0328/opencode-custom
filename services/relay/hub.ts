import type { ServerWebSocket } from "bun"
import { directory } from "./store"

type Device = ServerWebSocket<{ device: string }>
type Pending = {
  socket: Device
  phone: string
  receive: (frame: Frame) => void
  stop: (status: number) => void
}
/** How a pairing request ends: the device approved it, refused it, or the approval window and the invitation ran out. */
type PairOutcome = "approved" | "rejected" | "expired"
/** A redemption held until the owning device confirms it: the phone polls the id, the device answers over its socket. */
type PairRequest = {
  id: string
  device: string
  /** The raw invitation code; approval consumes it, the store itself keeps only digests. */
  code: string
  /** The visitor's cookie when it asked, empty for a visitor the hub has never granted. */
  phone: string
  name?: string
  kind?: string
  expiresAt: number
  outcome: "pending" | PairOutcome
  /** The phone credential an approval granted, served to the phone's poll. */
  key?: string
  timer: ReturnType<typeof setTimeout>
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
  /** Open self-registration stays off unless a deployment turns it on; manual CLI enrollment always stays. */
  openEnroll?: boolean
  /** Enrollment attempts one source IP may make per hour. */
  enrollPerHour?: number
  /** Devices one source IP may hold. */
  maxDevicesPerIp?: number
  /** Requests one device may hold forwarded at once; its single socket already caps concurrent connections. */
  maxForwardsPerDevice?: number
  /** How often the hub re-reads the device table so a governance revoke drops the live connection. */
  reconcileMs?: number
  /** How long one pairing request waits for the device's decision, independent of the invitation's own lifetime. */
  pairApprovalMs?: number
}) {
  const sockets = new Map<string, Device>()
  const pending = new Map<string, Pending>()
  const db = options.db
  const base = options.base
  const openEnroll = options.openEnroll ?? false
  const enrollPerHour = options.enrollPerHour ?? 5
  const maxDevicesPerIp = options.maxDevicesPerIp ?? 5
  const maxForwardsPerDevice = options.maxForwardsPerDevice ?? 16
  const reconcileMs = options.reconcileMs ?? 5_000
  const pairApprovalMs = options.pairApprovalMs ?? 60_000
  const secure = base.protocol === "https:"
  const cookie = secure ? "__Secure-oc_phone" : "oc_phone"
  if (!base.pathname.endsWith("/") || (!secure && !["127.0.0.1", "localhost"].includes(base.hostname))) {
    throw new Error("Use an HTTPS base URL with a trailing slash")
  }

  // Enrollment limiting lives in this process: a restart clears the windows, which still blunts one-IP abuse.
  const enrolls = new Map<string, number[]>()
  const forwards = new Map<string, number>()

  // Pairing requests wait in this process too: a restart ends them, and the phone's next poll reads the loss.
  const pairRequests = new Map<string, PairRequest>()
  const pairByCode = new Map<string, string>()

  /** The phone credential a paired response hands out, under the same cookie the immediate pairing used. */
  function paired(key: string) {
    return new Response(null, {
      status: 204,
      headers: {
        "set-cookie": `${cookie}=${key}; Path=${base.pathname}hub/; Max-Age=31536000; HttpOnly; SameSite=Strict${
          secure ? "; Secure" : ""
        }`,
      },
    })
  }

  /** Ends one pairing request: the phone's poll reads the outcome, and the owning device closes its confirmation. */
  function endPair(request: PairRequest, outcome: PairOutcome, key?: string) {
    request.outcome = outcome
    if (key) request.key = key
    if (pairByCode.get(request.code) === request.id) pairByCode.delete(request.code)
    sockets.get(request.device)?.send(JSON.stringify({ type: "pair-ended", id: request.id, outcome }))
    // Keep the settled request pollable, so a phone that was slow to see the outcome still reads it.
    setTimeout(() => pairRequests.delete(request.id), pairApprovalMs).unref()
  }

  /** Drops requests whose grace passed; a code whose request ended starts a fresh one when the phone retries. */
  function sweepPairings() {
    const now = Date.now()
    for (const [id, request] of pairRequests) {
      if (now - request.expiresAt <= pairApprovalMs) continue
      clearTimeout(request.timer)
      pairRequests.delete(id)
      if (pairByCode.get(request.code) === id) pairByCode.delete(request.code)
    }
  }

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
      // A redemption no longer grants anything by itself: it holds as a pairing request until the device confirms it.
      if (url.pathname === "/hub/pair" && req.method === "POST") {
        const input = await req.json().catch(() => null)
        if (!input || typeof input !== "object" || !("code" in input) || typeof input.code !== "string")
          return failure(403)
        sweepPairings()
        const code = input.code
        const held = pairByCode.get(code)
        if (held !== undefined) {
          const existing = pairRequests.get(held)
          // One request per code: a retry while it waits reads the same pending request instead of stacking
          // confirmations on the device.
          if (existing && existing.outcome === "pending")
            return Response.json(
              { id: existing.id, expires_in: Math.max(1, Math.ceil((existing.expiresAt - Date.now()) / 1000)) },
              { status: 202 },
            )
          pairByCode.delete(code)
        }
        const device = db.peek(code)
        if (!device) return failure(403)
        // Without a live connection there is no computer to confirm; the visitor retries once it is back online.
        if (!sockets.has(device)) return refusal(503, "device-offline")
        const id = crypto.randomUUID()
        const expiresAt = Date.now() + pairApprovalMs
        const request: PairRequest = {
          id,
          device,
          code,
          phone,
          name: "name" in input && typeof input.name === "string" ? input.name.slice(0, 120) : undefined,
          kind: "kind" in input && typeof input.kind === "string" ? input.kind.slice(0, 120) : undefined,
          expiresAt,
          outcome: "pending",
          timer: setTimeout(() => {
            if (request.outcome === "pending") endPair(request, "expired")
          }, pairApprovalMs),
        }
        request.timer.unref()
        pairRequests.set(id, request)
        pairByCode.set(code, id)
        sockets.get(device)?.send(
          JSON.stringify({
            type: "pair-request",
            id,
            name: request.name,
            kind: request.kind,
            expiresIn: Math.ceil(pairApprovalMs / 1000),
          }),
        )
        return Response.json({ id, expires_in: Math.ceil(pairApprovalMs / 1000) }, { status: 202 })
      }
      if (url.pathname === "/hub/devices" && req.method === "GET") {
        return Response.json(
          db.list(phone).map((row) => ({ ...row, online: sockets.has(row.id) })),
          {
            headers: { "cache-control": "no-store" },
          },
        )
      }
      // The visitor polls this to learn the request's outcome; the id is the unguessable capability.
      const pairStatus = /^\/hub\/pair\/([a-f0-9-]+)$/.exec(url.pathname)
      if (pairStatus && ["GET", "HEAD"].includes(req.method)) {
        sweepPairings()
        const request = pairRequests.get(pairStatus[1])
        if (!request) return refusal(404, "unknown")
        if (request.outcome === "pending")
          return request.expiresAt > Date.now()
            ? Response.json({ status: "pending" })
            : refusal(410, "expired")
        if (request.outcome === "approved" && request.key) return paired(request.key)
        return refusal(410, request.outcome)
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
          if (frame.type === "pair-approve" || frame.type === "pair-reject") {
            if (typeof frame.id !== "string") return
            const request = pairRequests.get(frame.id)
            // Answer every decision with the request's outcome, so the device never waits on one that already ended.
            if (!request || request.device !== socket.data.device || request.outcome !== "pending") {
              const outcome = request && request.outcome !== "pending" ? request.outcome : "expired"
              socket.send(JSON.stringify({ type: "pair-ended", id: frame.id, outcome }))
              return
            }
            clearTimeout(request.timer)
            if (frame.type === "pair-reject") return endPair(request, "rejected")
            const key = db.redeem(request.code, request.phone, { name: request.name, kind: request.kind })
            return endPair(request, key ? "approved" : "expired", key)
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
        // A request this device can no longer answer ends at once; the phone reads the expiry and may ask again.
        for (const request of pairRequests.values())
          if (request.device === socket.data.device && request.outcome === "pending") endPair(request, "expired")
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
      // Open self-registration is opt-in now: without RELAY_OPEN_ENROLL=true the deployment stays closed by default.
      openEnroll: process.env.RELAY_OPEN_ENROLL === "true",
      enrollPerHour: limit(process.env.RELAY_ENROLL_PER_HOUR, 5),
      maxDevicesPerIp: limit(process.env.RELAY_MAX_DEVICES_PER_IP, 5),
      maxForwardsPerDevice: limit(process.env.RELAY_MAX_FORWARDS_PER_DEVICE, 16),
    })
  }
}
