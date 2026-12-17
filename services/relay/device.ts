import { renderUnicodeCompact } from "../../packages/util/src/qr"
import { createInterface } from "node:readline"
import WebSocket from "ws"

const MAX_CHUNK = 48 * 1024

type RequestMessage = {
  type: "request"
  id: string
  method: string
  path: string
  headers: Record<string, string>
  body: string
}

/** How a pairing request ended: the device approved it, refused it, or the hub's window and invitation ran out. */
export type PairOutcome = "approved" | "rejected" | "expired"

/** One redemption the hub holds until this device decides it. */
export type PairRequest = { id: string; name?: string; kind?: string; expiresIn: number }

type DeviceMessage =
  | RequestMessage
  | { type: "cancel"; id: string }
  | { type: "pair"; url: string }
  | { type: "pair" }
  | { type: "pair-request"; id: string; name?: string; kind?: string; expiresIn: number }
  | { type: "pair-ended"; id: string; outcome: PairOutcome }
  | { type: "visitors"; id: string; visitors: readonly { id: string; name?: string; kind?: string }[] }
  | { type: "revoke-visitor"; id: string; removed: boolean }

export type ConnectOptions = {
  entry: string
  accessCode: string
  server: string
  username?: string
  password?: string
  onPair?: (url: string) => void
  onStatus?: (online: boolean) => void
  onRequest?: () => void
  /** A visitor redeemed an invitation; the device must approvePair or rejectPair before the request expires. */
  onPairRequest?: (request: PairRequest) => void
  /** A pairing request ended without this device deciding it: the approval window or the invitation ran out. */
  onPairEnded?: (id: string, outcome: PairOutcome) => void
  /** The hub refused this credential (a revoked device key): reconnecting cannot fix it, so the connection ends. */
  onAuthFailed?: () => void
  endpoint?: () => { url: string; headers: Readonly<Record<string, string>> } | undefined
  signal?: AbortSignal
}

export type DeviceConnection = {
  disconnect(): void
  pair(): void
  /** Approve one pending pairing request; resolves with how the hub settled it, or rejects when the relay drops. */
  approvePair(id: string): Promise<PairOutcome>
  /** Refuse one pending pairing request; resolves with how the hub settled it, or rejects when the relay drops. */
  rejectPair(id: string): Promise<PairOutcome>
  online(): boolean
  visitors(): Promise<readonly { id: string; name?: string; kind?: string }[]>
  revokeVisitor(id: string): Promise<boolean>
  done: Promise<void>
}

/** Connects this device to the hub and proxies only /api/ and /blackbean/ requests to one explicit loopback server. */
export function connect(options: ConnectOptions): DeviceConnection {
  const entry = parseEntry(options.entry)
  const server = parseLoopbackServer(options.server)
  const username = options.username ?? process.env.OPENCODE_SERVER_USERNAME ?? "opencode"
  const password = options.password ?? process.env.OPENCODE_SERVER_PASSWORD ?? process.env.OPENCODE_PASSWORD
  const socketUrl = new URL("hub/connect", entry)
  socketUrl.protocol = socketUrl.protocol === "https:" ? "wss:" : "ws:"
  const controllers = new Map<string, AbortController>()
  const management = new Map<string, { resolve: (value: DeviceMessage) => void; reject: (error: Error) => void }>()
  // One waiter per pairing decision: the hub answers approve/reject with the request's outcome.
  const pairings = new Map<
    string,
    { resolve: (value: PairOutcome) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }
  >()
  let stopped = false
  let socket: WebSocket | undefined
  let retry = 0
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let heartbeat: ReturnType<typeof setInterval> | undefined
  let finish!: () => void
  const done = new Promise<void>((resolve) => (finish = resolve))

  const disconnect = () => {
    if (stopped) return
    stopped = true
    options.signal?.removeEventListener("abort", disconnect)
    if (retryTimer) clearTimeout(retryTimer)
    clearInterval(heartbeat)
    controllers.forEach((controller) => controller.abort())
    controllers.clear()
    failManagement()
    socket?.close(1000, "device disconnected")
    finish()
  }

  // The hub turned this device away: the credential is gone, so there is nothing to retry with.
  const rejected = () => {
    if (stopped) return
    stopped = true
    options.signal?.removeEventListener("abort", disconnect)
    if (retryTimer) clearTimeout(retryTimer)
    clearInterval(heartbeat)
    controllers.forEach((controller) => controller.abort())
    controllers.clear()
    failManagement()
    socket?.close()
    options.onAuthFailed?.()
    finish()
  }

  options.signal?.addEventListener("abort", disconnect, { once: true })
  if (options.signal?.aborted) disconnect()
  if (!stopped) open()
  return {
    disconnect,
    pair: () => send({ type: "pair" }),
    approvePair: (id) => decide(id, "pair-approve"),
    rejectPair: (id) => decide(id, "pair-reject"),
    online: () => socket?.readyState === WebSocket.OPEN,
    visitors: async () => {
      const result = await manage({ type: "visitors" })
      if (result.type !== "visitors") throw new Error("Invalid relay response")
      return result.visitors
    },
    revokeVisitor: async (visitor) => {
      const result = await manage({ type: "revoke-visitor", visitor })
      if (result.type !== "revoke-visitor") throw new Error("Invalid relay response")
      return result.removed
    },
    done,
  }

  /** Sends one pairing decision and waits for the hub to settle the request with it; a bounded wait, like `manage`. */
  function decide(id: string, type: "pair-approve" | "pair-reject"): Promise<PairOutcome> {
    if (socket?.readyState !== WebSocket.OPEN) return Promise.reject(new Error("Relay disconnected"))
    const outcome = Promise.withResolvers<PairOutcome>()
    const timer = setTimeout(() => {
      pairings.delete(id)
      outcome.reject(new Error("Pairing decision timed out"))
    }, 10_000)
    pairings.set(id, {
      resolve: (value) => {
        clearTimeout(timer)
        pairings.delete(id)
        outcome.resolve(value)
      },
      reject: (error) => {
        clearTimeout(timer)
        pairings.delete(id)
        outcome.reject(error)
      },
      timer,
    })
    send({ type, id })
    return outcome.promise
  }

  function open() {
    if (stopped) return
    const current = new WebSocket(socketUrl.href, {
      headers: { Authorization: `Bearer ${options.accessCode}` },
    })
    socket = current
    // A network change can leave the socket OPEN long after the hub has lost it.
    // Bound both the handshake and the wait for a pong without relying on a close event.
    let waiting = false
    heartbeat = setInterval(() => {
      if (current.readyState !== WebSocket.OPEN || waiting) {
        lost()
        current.terminate()
        return
      }
      waiting = true
      current.ping()
    }, 10_000)
    current.on("pong", () => {
      waiting = false
    })
    current.on("open", () => {
      if (socket !== current || stopped) return current.close()
      retry = 0
      if (options.onStatus) return options.onStatus(true)
      console.log("已连接到入口")
    })
    current.on("message", (data, binary) => {
      if (socket !== current || stopped || binary) return
      void receive(data.toString())
    })
    current.on("close", (code: number) => {
      // The hub drops a revoked device with 4001; retrying the same credential would only be turned away again.
      if (code === 4001) return rejected()
      lost()
    })
    current.on("error", lost)
    current.on("unexpected-response", (_request, response) => {
      if (response.statusCode === 403) return rejected()
      lost()
    })

    function lost() {
      if (socket !== current || stopped) return
      clearInterval(heartbeat)
      socket = undefined
      controllers.forEach((controller) => controller.abort())
      controllers.clear()
      failManagement()
      retryTimer = setTimeout(open, Math.min(30_000, 500 * 2 ** Math.min(retry++, 6)))
      if (options.onStatus) return options.onStatus(false)
      console.log("入口连接已断开，正在重连…")
    }
  }

  async function receive(text: string) {
    let message: DeviceMessage
    try {
      message = JSON.parse(text) as DeviceMessage
    } catch {
      return
    }
    if (message.type === "pair" && "url" in message && typeof message.url === "string") {
      if (options.onPair) return options.onPair(message.url)
      console.log(`配对链接：${message.url}`)
      console.log(renderUnicodeCompact(message.url))
      return
    }
    if (message.type === "pair") return
    if (message.type === "pair-request" && typeof message.id === "string") {
      options.onPairRequest?.({ id: message.id, name: message.name, kind: message.kind, expiresIn: message.expiresIn })
      return
    }
    if (message.type === "pair-ended" && typeof message.id === "string") {
      const waiting = pairings.get(message.id)
      if (waiting) return waiting.resolve(message.outcome)
      options.onPairEnded?.(message.id, message.outcome)
      return
    }
    if (message.type === "visitors" || message.type === "revoke-visitor") {
      management.get(message.id)?.resolve(message)
      return
    }
    if (message.type === "cancel") {
      controllers.get(message.id)?.abort()
      return
    }
    if (message.type !== "request" || !message.id) return
    const controller = new AbortController()
    controllers.set(message.id, controller)
    try {
      const endpoint = options.endpoint?.()
      if (options.endpoint && !endpoint) throw new Error("local server unavailable")
      const target = endpoint ? parseLoopbackServer(endpoint.url) : server
      const url = new URL(message.path, target)
      if (
        url.origin !== target.origin ||
        (!url.pathname.startsWith("/api/") && !url.pathname.startsWith("/blackbean/"))
      )
        throw new Error("request path rejected")

      const headers = new Headers()
      for (const [name, value] of Object.entries(message.headers)) {
        const key = name.toLowerCase()
        if (
          key === "authorization" ||
          key === "cookie" ||
          key === "host" ||
          key === "content-length" ||
          key.startsWith("sec-")
        )
          continue
        headers.set(name, value)
      }
      if (endpoint) {
        for (const [name, value] of Object.entries(endpoint.headers)) headers.set(name, value)
      } else if (password)
        headers.set("authorization", `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`)
      headers.set("accept-encoding", "identity")

      const response = await fetch(url, {
        method: message.method,
        headers,
        body: ["GET", "HEAD"].includes(message.method.toUpperCase()) ? undefined : Buffer.from(message.body, "base64"),
        redirect: "manual",
        signal: controller.signal,
      })
      if (response.ok) options.onRequest?.()
      send({
        type: "head",
        id: message.id,
        status: response.status,
        headers: Object.fromEntries([...response.headers].filter(([name]) => name.toLowerCase() !== "set-cookie")),
      })
      if (response.status >= 300 && response.status < 400) {
        await response.body?.cancel()
        send({ type: "end", id: message.id })
        return
      }
      if (response.body) {
        const reader = response.body.getReader()
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          for (let offset = 0; offset < value.length; offset += MAX_CHUNK) {
            send({
              type: "chunk",
              id: message.id,
              data: Buffer.from(value.subarray(offset, offset + MAX_CHUNK)).toString("base64"),
            })
          }
        }
      }
      send({ type: "end", id: message.id })
    } catch {
      if (!controller.signal.aborted) send({ type: "error", id: message.id })
    } finally {
      controllers.delete(message.id)
    }
  }

  function send(message: object) {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
  }

  function failManagement() {
    for (const request of management.values()) request.reject(new Error("Relay disconnected"))
    management.clear()
    for (const waiting of pairings.values()) {
      clearTimeout(waiting.timer)
      waiting.reject(new Error("Relay disconnected"))
    }
    pairings.clear()
  }

  function manage(message: object): Promise<DeviceMessage> {
    if (socket?.readyState !== WebSocket.OPEN) return Promise.reject(new Error("Relay disconnected"))
    const id = crypto.randomUUID()
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        management.delete(id)
        reject(new Error("Relay management timed out"))
      }, 10_000)
      management.set(id, {
        resolve: (value) => {
          clearTimeout(timer)
          management.delete(id)
          resolve(value)
        },
        reject: (error) => {
          clearTimeout(timer)
          reject(error)
        },
      })
      send({ ...message, id })
    })
  }
}

async function main() {
  const entry = process.env.OPENCODE_RELAY_ENTRY
  const accessCode = process.env.OPENCODE_RELAY_ACCESS_CODE
  const server = process.env.OPENCODE_RELAY_SERVER
  if (!entry || !accessCode || !server) {
    throw new Error("请设置 OPENCODE_RELAY_ENTRY、OPENCODE_RELAY_ACCESS_CODE 和 OPENCODE_RELAY_SERVER")
  }

  const controller = new AbortController()
  const connection = connect({ entry, accessCode, server, signal: controller.signal })
  const input = createInterface({ input: process.stdin, output: process.stdout, terminal: true })
  console.log("输入 pair 发起配对，输入 disconnect 或按 Ctrl+C 断开。")
  input.on("line", (line) => {
    if (line.trim() === "disconnect") {
      input.close()
      controller.abort()
      return
    }
    if (line.trim() === "pair") connection.pair()
  })
  process.once("SIGINT", () => {
    input.close()
    controller.abort()
  })
  await connection.done
  input.close()
}

function parseEntry(value: string) {
  const url = new URL(value)
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.search || url.hash)
    throw new Error("入口必须是 HTTPS URL（本机测试可用 HTTP），且不能带账号、查询串或片段")
  if (url.protocol === "http:" && !isLoopback(url.hostname)) throw new Error("非本机入口必须使用 HTTPS")
  url.pathname = `${url.pathname.replace(/\/+$/, "")}/`
  return url
}

function parseLoopbackServer(value: string) {
  const url = new URL(value)
  if (!["http:", "https:"].includes(url.protocol) || !isLoopback(url.hostname) || url.username || url.password)
    throw new Error("本地服务必须是明确指定的 loopback HTTP(S) origin")
  if (url.pathname !== "/" || url.search || url.hash) throw new Error("本地服务只接受 origin，不接受路径、查询串或片段")
  return url
}

function isLoopback(hostname: string) {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]" || hostname === "::1"
}

if (import.meta.main)
  void main().catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  })
