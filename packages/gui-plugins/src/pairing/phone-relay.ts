import { connect, type DeviceConnection, type PairOutcome, type PairRequest } from "../../../../services/relay/device"
import type { ServerEndpoint } from "@opencode/plugin/gui/main"

export type { PairOutcome, PairRequest }

type Invitation = { code: string; expires_in: number }

type Connection = {
  device: DeviceConnection
  pending: ReturnType<typeof Promise.withResolvers<Invitation>>[]
}

/** This desktop owns a single outgoing connection across all of its windows. */
export function phoneRelay(options: {
  entry: string
  key: () => string
  endpoint: () => ServerEndpoint | undefined
  /** The hub rejected this device's credential; no reconnect can fix it until a new key is enrolled. */
  onRevoked?: () => void
  /** A visitor redeemed an invitation and waits for this device to approve or refuse it. */
  onPairRequest?: (request: PairRequest) => void
  /** A pairing request ended without this device deciding it: its window ran out, or the device dropped. */
  onPairEnded?: (id: string, outcome: PairOutcome) => void
  /** The connection went offline; requests it carried can no longer be confirmed. */
  onOffline?: () => void
}) {
  // Only the public link moved. The desktop still connects to the original relay and validates its invitations.
  const page = new URL(options.entry)

  if (page.pathname === "/opencode/") page.pathname = "/blackbean/"

  let current: Connection | undefined
  let waiting: ReturnType<typeof Promise.withResolvers<void>>[] = []

  function endpoint() {
    const server = options.endpoint()

    return server?.sameMachine ? server : undefined
  }

  function disconnect() {
    const connection = current
    current = undefined
    connection?.device.disconnect()
    connection?.pending.forEach((request) => request.reject(new Error("Disconnected")))
    waiting.splice(0).forEach((request) => request.reject(new Error("Disconnected")))
  }

  function start() {
    if (current?.device.online()) return true
    disconnect()
    const pending: Connection["pending"] = []

    try {
      const accessCode = options.key()

      if (!/^[a-zA-Z0-9_-]{43}$/.test(accessCode)) return false

      const device = connect({
        entry: options.entry,
        accessCode,
        // Main can start before the sidecar. Resolve its current port and headers on every phone request.
        server: "http://127.0.0.1",
        endpoint,
        onStatus(online) {
          if (online) {
            waiting.splice(0).forEach((request) => request.resolve())

            return
          }

          pending.splice(0).forEach((request) => request.reject(new Error("Offline")))
          waiting.splice(0).forEach((request) => request.reject(new Error("Offline")))
          options.onOffline?.()
        },
        onPairRequest(request) {
          options.onPairRequest?.(request)
        },
        onPairEnded(id, outcome) {
          options.onPairEnded?.(id, outcome)
        },
        onPair(url) {
          // The hub answers a `pair` frame with the invitation URL. Resolve the oldest pending request, keeping its
          // slot until this response so a late code cannot replace a newer invitation in another window.
          const request = pending.shift()
          const link = URL.parse(url)

          if (!request) return
          const code = link && new URLSearchParams(link.hash.slice(1)).get("pair")

          if (!code || url !== `${options.entry}#pair=${code}` || !/^[a-zA-Z0-9_-]{43}$/.test(code))
            return request.reject(new Error("Invalid invitation"))
          request.resolve({ code, expires_in: 120 })
        },
        onAuthFailed() {
          // The credential is gone: end the wait with it and let main register a new one before reconnecting.
          pending.splice(0).forEach((request) => request.reject(new Error("Offline")))
          waiting.splice(0).forEach((request) => request.reject(new Error("Revoked")))
          disconnect()
          options.onRevoked?.()
        },
      })

      current = { device, pending }

      return true
    } catch {
      return false
    }
  }

  /** Resolves when the current connection is online; rejects when it drops or the hub rejects the credential. */
  function waitConnected(signal: AbortSignal) {
    signal.throwIfAborted()

    if (current?.device.online()) return Promise.resolve()

    const request = Promise.withResolvers<void>()
    waiting.push(request)

    const abort = () => {
      const at = waiting.indexOf(request)

      if (at < 0) return

      waiting.splice(at, 1)
      request.reject(signal.reason)
    }

    signal.addEventListener("abort", abort, { once: true })

    return request.promise.finally(() => signal.removeEventListener("abort", abort))
  }

  return {
    start,
    disconnect,
    waitConnected,
    address: () => (current?.device.online() && endpoint() ? page.href : ""),
    /** This device's decision on one pending pairing request; rejects when the relay is gone before it settles. */
    approvePair(id: string): Promise<PairOutcome> {
      if (!current?.device.online()) return Promise.reject(new Error("Offline"))

      return current.device.approvePair(id)
    },
    rejectPair(id: string): Promise<PairOutcome> {
      if (!current?.device.online()) return Promise.reject(new Error("Offline"))

      return current.device.rejectPair(id)
    },
    visitors() {
      if (!current?.device.online()) throw new Error("Offline")

      return current.device.visitors()
    },
    revokeVisitor(id: string) {
      if (!current?.device.online()) throw new Error("Offline")

      return current.device.revokeVisitor(id)
    },
    async invite(signal: AbortSignal) {
      signal.throwIfAborted()

      if (!current?.device.online() || !endpoint()) throw new Error("Offline")
      const request = Promise.withResolvers<Invitation>()
      const cancel = () => request.reject(new Error("Invitation cancelled"))

      // Replies are ordered. Keep a cancelled slot until its response or disconnection, so a late code cannot
      // replace a newer invitation in another window.
      current.pending.push(request)
      signal.addEventListener("abort", cancel, { once: true })
      current.device.pair()

      return request.promise.finally(() => signal.removeEventListener("abort", cancel))
    },
  }
}