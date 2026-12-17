// Local operation logging, client side. `reportOperation` hands an entry to the one sink installed by a host (the
// desktop renderer forwards it to main over IPC; the web app installs no sink, so it is a no-op there). No entry ever
// leaves the machine: the only consumer writes it to a local file. Keep this module free of Node-only imports so the
// renderer can bundle it.

export type OperationLogCategory = "api" | "ui"

export interface OperationLogEntry {
  readonly category: OperationLogCategory
  readonly action: string
  readonly data?: Readonly<Record<string, unknown>>
}

export type OperationLogSink = (entry: OperationLogEntry) => void

let sink: OperationLogSink | undefined

export function setOperationLogSink(next: OperationLogSink | undefined): void {
  sink = next
}

export function reportOperation(entry: OperationLogEntry): void {
  sink?.(entry)
}

// Sensitive keys are matched on their normalized form (lowercased, separators removed) so `apiKey`, `API_KEY`,
// `x-api-key` and `client_secret` all redact. A bare `key` is matched exactly, not as a suffix, so `monkey` and
// `keyboard` pass through while `key`, `keys` and `secretKey` redact.
const SENSITIVE_NAMES = new Set([
  "key",
  "keys",
  "password",
  "passwd",
  "pwd",
  "secret",
  "token",
  "auth",
  "authorization",
  "credential",
  "credentials",
  "cookie",
  "bearer",
  "apikey",
])

const SENSITIVE_SUFFIXES = [
  "password",
  "passwd",
  "secret",
  "token",
  "authorization",
  "credential",
  "credentials",
  "cookie",
  "apikey",
  "privatekey",
  "accesskey",
  "secretkey",
] as const

export function isSensitiveKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[-_\s.]/g, "")
  if (SENSITIVE_NAMES.has(normalized)) return true
  return SENSITIVE_SUFFIXES.some((suffix) => normalized.length > suffix.length && normalized.endsWith(suffix))
}

export function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact)
  if (value !== null && typeof value === "object") {
    const result: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value)) {
      result[key] = isSensitiveKey(key) ? "***" : redact(item)
    }
    return result
  }
  return value
}
