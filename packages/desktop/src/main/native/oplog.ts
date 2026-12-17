export * as OperationLog from "./oplog.js"

import { Context, Effect, Layer } from "effect"
import { make } from "@opencode/util/oplog/writer"
import type { Oplog } from "@opencode/util/oplog/writer"

export interface Interface {
  readonly append: (entries: ReadonlyArray<unknown>) => Effect.Effect<void>
}

export class Service extends Context.Service<Service, Interface>()("opencode/desktop/OperationLog") {}

const noop: Oplog = { append: () => Effect.void }

// The renderer forwards operation-log entries over IPC; this service writes them to the local log file under the
// data directory. Nothing leaves the machine, and a write failure never fails the app or its IPC handler.
export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const oplog = yield* make().pipe(
      Effect.catch((error) =>
        Effect.logWarning("failed to initialize operation log", { error }).pipe(Effect.as(noop)),
      ),
    )

    return Service.of({ append: (entries) => oplog.append(entries).pipe(Effect.catch(() => Effect.void)) })
  }),
)
