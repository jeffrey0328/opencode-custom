import { setOperationLogSink, type OperationLogEntry } from "@opencode/util/oplog"
import { api } from "./api"

const FLUSH_INTERVAL_MS = 200

const MAX_BATCH = 200

// Installs the operation-log sink for this window's renderer. Entries collect for a short window and flush in one IPC
// call so a burst of API calls or toggles costs one message, not one per entry.
export function startOperationLog() {
  let pending: OperationLogEntry[] = []
  let timer: ReturnType<typeof setTimeout> | undefined

  const flush = () => {
    timer = undefined

    if (pending.length === 0) return
    const batch = pending
    pending = []
    void api.recordOperationLog(batch).catch(() => undefined)
  }

  setOperationLogSink((entry) => {
    pending.push(entry)

    if (pending.length >= MAX_BATCH) {
      if (timer) clearTimeout(timer)
      flush()

      return
    }

    if (!timer) timer = setTimeout(flush, FLUSH_INTERVAL_MS)
  })

  return () => {
    setOperationLogSink(undefined)

    if (timer) clearTimeout(timer)
    flush()
  }
}
