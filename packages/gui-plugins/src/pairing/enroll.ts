import { Option, Schema } from "effect"
import type { RemoteFailure } from "./contract"

export type EnrollResult = { ok: true; code: string } | { ok: false; reason: RemoteFailure }

/** How long one registration request may take before it counts as unreachable. */
const ENROLL_TIMEOUT_MS = 6_000

const CODE = /^[a-zA-Z0-9_-]{43}$/

/** The relay answers a registration with its one-time code, or a refusal carrying its reason. */
const Answer = Schema.Struct({ code: Schema.optional(Schema.String), error: Schema.optional(Schema.String) })

const decode = Schema.decodeUnknownOption(Answer)

/**
 * Registers this computer with the relay's open self-registration endpoint and returns its access code. The relay
 * keeps only the digest of the code and returns it in plaintext once; the caller stores it as this installation's
 * device key. Every failure maps to the reason the page shows guidance for: an unreachable relay, a throttled
 * registration, enrollment turned off (or this network holding too many devices), and anything else the relay
 * answered, which no newer endpoint recognizes.
 */
export async function enrollDevice(entry: string, name: string, signal?: AbortSignal): Promise<EnrollResult> {
  let response: Response

  try {
    response = await fetch(new URL("hub/enroll", entry), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name }),
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(ENROLL_TIMEOUT_MS)])
        : AbortSignal.timeout(ENROLL_TIMEOUT_MS),
    })
  } catch {
    return { ok: false, reason: "network" }
  }

  const answer = decode(await response.json().catch(() => null))

  if (response.status === 429) return { ok: false, reason: "rate-limited" }

  if (!response.ok) {
    // A relay without the endpoint answers its own 403; only the named refusals mean enrollment is governed.
    const error = Option.isNone(answer) ? "" : (answer.value.error ?? "")

    if (error === "enroll-disabled" || error === "device-limit") return { ok: false, reason: "enroll-disabled" }

    return { ok: false, reason: "relay-unavailable" }
  }

  const code = Option.isNone(answer) ? undefined : answer.value.code

  return code && CODE.test(code) ? { ok: true, code } : { ok: false, reason: "relay-unavailable" }
}