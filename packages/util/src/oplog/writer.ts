// Local operation log writer. Owns the file on disk: appends redacted JSON lines to `oplog.log` under the data
// directory and rotates the file once it passes `maxBytes`, keeping at most `maxFiles` rotated files. Only the desktop
// main process imports this; the renderer reaches it through IPC. Nothing here sends data anywhere.

import { Effect, FileSystem } from "effect"
import type { PlatformError } from "effect/PlatformError"
import path from "node:path"
import { redact } from "../oplog.js"
import { Global } from "../global.js"

export const ACTIVE_FILE = "oplog.log"
export const OPLOG_MAX_BYTES = 1024 * 1024
export const OPLOG_MAX_FILES = 5

// A monotonic suffix so two rotations inside the same second still get distinct file names.
let rotationSequence = 0

export interface Oplog {
  readonly append: (entries: ReadonlyArray<unknown>) => Effect.Effect<void, PlatformError>
}

export interface OplogOptions {
  readonly directory?: string
  readonly maxBytes?: number
  readonly maxFiles?: number
}

export function make(options: OplogOptions = {}): Effect.Effect<Oplog, PlatformError, FileSystem.FileSystem> {
  const directory = options.directory ?? path.join(Global.Path.data, "oplog")
  const maxBytes = options.maxBytes ?? OPLOG_MAX_BYTES
  const maxFiles = options.maxFiles ?? OPLOG_MAX_FILES
  const active = path.join(directory, ACTIVE_FILE)

  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    yield* fs.makeDirectory(directory, { recursive: true })

    return {
      append(entries) {
        return Effect.gen(function* () {
          if (entries.length === 0) return
          yield* rotateIfFull(fs, { active, directory, maxBytes, maxFiles })
          const lines = entries.map((entry) => `${JSON.stringify(record(entry))}\n`).join("")
          yield* fs.writeFile(active, new TextEncoder().encode(lines), { flag: "a" })
        })
      },
    }
  })
}

function rotateIfFull(
  fs: FileSystem.FileSystem,
  input: { readonly active: string; readonly directory: string; readonly maxBytes: number; readonly maxFiles: number },
) {
  return Effect.gen(function* () {
    const info = yield* fs.stat(input.active).pipe(Effect.orElseSucceed(() => undefined))
    if (!info || info.size < input.maxBytes) return
    yield* fs
      .rename(input.active, path.join(input.directory, `oplog-${stamp()}.log`))
      .pipe(Effect.ignore)
    yield* prune(fs, input)
  })
}

function prune(fs: FileSystem.FileSystem, input: { readonly directory: string; readonly maxFiles: number }) {
  return Effect.gen(function* () {
    const entries = yield* fs.readDirectory(input.directory).pipe(Effect.orElseSucceed(() => []))
    const rotated = entries.filter((name) => /^oplog-\d{8}T\d{6}-\d+\.log$/.test(name)).sort()
    const excess = rotated.slice(0, Math.max(0, rotated.length - input.maxFiles))
    yield* Effect.forEach(
      excess,
      (name) => fs.remove(path.join(input.directory, name)).pipe(Effect.ignore),
      { discard: true },
    )
  })
}

function record(entry: unknown) {
  return { time: new Date().toISOString(), ...(redact(entry) as Record<string, unknown>) }
}

function stamp() {
  rotationSequence += 1
  const base = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "")
  return `${base}-${rotationSequence}`
}
