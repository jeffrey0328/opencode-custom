export type PhoneError =
  | "phoneHub.error"
  | "phoneHub.cameraError"
  | "phoneHub.invalidCode"
  | "phoneHub.rejected"
  | "phoneHub.expired"

export type Mode =
  | { type: "idle" }
  | { type: "scanning" }
  | { type: "confirm"; id: string }
  /** The phone has no name yet: it asks for one before the pairing request is sent. */
  | { type: "naming"; code: string }
  /** One request is in flight: removing a device (`id`) or pairing with `code`. */
  | { type: "saving"; id?: string; code?: string }
  /** The redemption holds as a request; the computer confirms it while the phone waits. */
  | { type: "waiting"; id: string; code: string; expiresAt: number }
  /** `code` stays a pairing failure can retry inside the invitation's own lifetime. */
  | { type: "error"; key: PhoneError; code?: string }

export type Event =
  | { type: "remove"; id: string }
  | { type: "scan" | "cancel" | "saved" | "invalid" | "camera" }
  /** The user scanned or submitted a pairing link; `named` is whether the phone already has its own name. */
  | { type: "pair"; code: string; named: boolean }
  /** The hub accepted the redemption as a request waiting for the computer. */
  | { type: "waiting"; id: string; code: string; expiresAt: number }
  /** The computer approved: finish the save. */
  | { type: "approved" }
  /** The computer refused the request. */
  | { type: "declined" }
  /** The request expired or vanished; the code may still ask again inside its own lifetime. */
  | { type: "lapsed" }
  /** The save request failed or the wait gave up. */
  | { type: "failed" }
  /** Retry a pairing failure that still has its code. */
  | { type: "retry" }

export function transition(mode: Mode, event: Event): Mode {
  if (mode.type === "saving") {
    if (event.type === "saved") return { type: "idle" }

    if (event.type === "failed") return { type: "error", key: "phoneHub.error", code: mode.code }

    if (event.type === "waiting") return { type: "waiting", id: event.id, code: event.code, expiresAt: event.expiresAt }

    return mode
  }

  if (mode.type === "waiting") {
    if (event.type === "approved") return { type: "saving" }

    if (event.type === "declined") return { type: "error", key: "phoneHub.rejected", code: mode.code }

    if (event.type === "lapsed" || event.type === "failed")
      return { type: "error", key: event.type === "lapsed" ? "phoneHub.expired" : "phoneHub.error", code: mode.code }

    if (event.type === "cancel") return { type: "idle" }

    return mode
  }

  if (event.type === "remove") {
    if (mode.type === "confirm" && mode.id === event.id) return { type: "saving", id: event.id }

    return { type: "confirm", id: event.id }
  }

  if (event.type === "scan") return { type: "scanning" }

  if (event.type === "camera" && mode.type === "scanning") return { type: "error", key: "phoneHub.cameraError" }

  if (event.type === "invalid") return { type: "error", key: "phoneHub.invalidCode" }

  if (event.type === "pair") return event.named ? { type: "saving", code: event.code } : { type: "naming", code: event.code }

  if (event.type === "retry") {
    if (mode.type !== "error" || !mode.code) return mode

    return { type: "saving", code: mode.code }
  }

  if (event.type === "cancel") return { type: "idle" }

  return mode
}