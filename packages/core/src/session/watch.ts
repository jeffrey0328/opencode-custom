export * as SessionWatch from "./watch.js"

import { SessionWatch as Contract } from "@opencode/schema/session-watch"
import { DateTime, Effect, Schema } from "effect"
import { KV } from "../kv.js"
import { BackgroundResult } from "./background-result.js"
import type { SubagentReport } from "./execution/subagent-report.js"
import { SessionInbox } from "./inbox.js"
import { SessionMessage } from "./message.js"
import type { SessionSchema } from "./schema.js"
import type { SessionStore } from "./store.js"

export type Outcome = Exclude<SubagentReport.Outcome, { readonly type: "interrupted"; readonly reason: "shutdown" }>

export type Deps = {
  readonly kv: KV.Interface
  readonly store: Pick<SessionStore.Interface, "get">
  readonly inbox: SubagentReport.Inbox
  readonly wake: (sessionID: SessionSchema.ID) => Effect.Effect<void>
  readonly suspended: Effect.Effect<readonly SessionSchema.ID[]>
}

const prefix = "session-watch:"
const key = (watched: SessionSchema.ID, watcher: SessionSchema.ID) => `${prefix}${watched}:${watcher}`
const decode = Schema.decodeUnknownOption(Contract.Watch)

/**
 * One session waiting for another to finish a run. The record lives in KV until the watched session settles; the
 * notice carries a deterministic ID, so a delivery replayed after a crash lands as the same message.
 */
export const make = (deps: Deps) => {
  const arm = Effect.fn("SessionWatch.arm")(function* (watcher: SessionSchema.ID, watched: SessionSchema.ID) {
    const watch: Contract.Watch = { watcher, watched, armed: Date.now() }
    yield* deps.kv.set(key(watched, watcher), watch)
    return watch
  })

  const cancel = (watcher: SessionSchema.ID, watched: SessionSchema.ID) => deps.kv.remove(key(watched, watcher))

  const list = Effect.fn("SessionWatch.list")(function* (watcher: SessionSchema.ID) {
    const entries = yield* KV.scanAll(deps.kv, prefix)
    return entries.flatMap((entry) => {
      const watch = decode(entry.value)
      return watch._tag === "Some" && watch.value.watcher === watcher ? [watch.value] : []
    })
  })

  const deliver = Effect.fnUntraced(function* (watch: Contract.Watch, outcome: Outcome, idle: number) {
    const watcher = yield* deps.store.get(watch.watcher)
    if (!watcher) return
    const state = outcome.type === "succeeded" ? "completed" : outcome.type === "failed" ? "error" : "cancelled"
    const body =
      outcome.type === "failed"
        ? outcome.error.message
        : outcome.type === "interrupted"
          ? `Interrupted (${outcome.reason})`
          : "The session finished its run and is idle."
    yield* deps.inbox
      .admit({
        id: SessionMessage.ID.make(`msg_watch_${watch.watched}_${idle}`),
        sessionID: watch.watcher,
        item: {
          type: "synthetic",
          delivery: "steer",
          payload: SessionInbox.SyntheticPayload.make({
            text: BackgroundResult.render(
              `kind="session-watch" sessionID="${watch.watched}" state="${state}"`,
              body,
            ),
            description: `Session ${watch.watched} ${state}`,
            metadata: { source: "session.watch", watched: watch.watched, state },
          }),
        },
      })
      .pipe(
        Effect.catchTag("SessionInbox.LifecycleConflict", () =>
          Effect.logWarning("Session watch notice ID already used", { watch }),
        ),
      )
    if (!watcher.revert) yield* deps.wake(watch.watcher)
  })

  const fire = Effect.fnUntraced(function* (watch: Contract.Watch, outcome: Outcome) {
    // Removed before delivery: a crash in between is recovered by `recover`, which replays the same notice ID.
    yield* deps.kv.remove(key(watch.watched, watch.watcher))
    const watched = yield* deps.store.get(watch.watched)
    const idle = watched?.time.idle ? DateTime.toEpochMillis(watched.time.idle) : Date.now()
    yield* deliver(watch, outcome, idle)
  })

  /** Every watcher of a session that just settled. */
  const settle = Effect.fn("SessionWatch.settle")(function* (sessionID: SessionSchema.ID, outcome: Outcome) {
    const entries = yield* KV.scanAll(deps.kv, `${prefix}${sessionID}:`)
    yield* Effect.forEach(
      entries.flatMap((entry) => {
        const watch = decode(entry.value)
        return watch._tag === "Some" ? [watch.value] : []
      }),
      (watch) => fire(watch, outcome),
      { discard: true },
    )
  })

  /**
   * After a restart: a watch whose session went idle while no process was around still fires. Sessions that are
   * suspended or running settle later through `settle`; a watch armed after the last idle waits for the next run.
   */
  const recover = Effect.fn("SessionWatch.recover")(function* () {
    const entries = yield* KV.scanAll(deps.kv, prefix)
    const suspended = new Set(yield* deps.suspended)
    yield* Effect.forEach(
      entries,
      (entry) =>
        Effect.gen(function* () {
          const decoded = decode(entry.value)
          if (decoded._tag === "None") return yield* deps.kv.remove(entry.key)
          const watch = decoded.value
          const watched = yield* deps.store.get(watch.watched)
          if (!watched || !(yield* deps.store.get(watch.watcher))) return yield* deps.kv.remove(entry.key)
          if (!watched.time.idle || suspended.has(watch.watched)) return
          const idle = DateTime.toEpochMillis(watched.time.idle)
          if (idle <= watch.armed) return
          yield* deps.kv.remove(entry.key)
          yield* deliver(watch, outcomeOf(watched), idle)
        }),
      { discard: true },
    )
  })

  return { arm, cancel, list, settle, recover }
}

function outcomeOf(session: SessionSchema.Info): Outcome {
  if (session.outcome === "failed") return { type: "failed", error: { message: "The session failed" } }
  if (session.outcome === "interrupted") return { type: "interrupted", reason: "user" }
  return { type: "succeeded" }
}
