import type { FileSystem } from "@opencode/core/filesystem"
import { describe, expect } from "bun:test"
import { AIError, TransportError } from "@opencode/ai/effect"
import { Bus } from "@opencode/core/bus"
import { Database } from "@opencode/core/database/database"
import { AppNodeBuilder } from "@opencode/core/effect/app-node-builder"
import { Instance } from "@opencode/core/instance/service"
import { Job } from "@opencode/core/job"
import { KV } from "@opencode/core/kv"
import { LocationServiceMap } from "@opencode/core/location-service-map"
import type { LocationServices } from "@opencode/core/location-services"
import { Project } from "@opencode/core/project"
import { ProjectTable } from "@opencode/core/project/sql"
import { AbsolutePath } from "@opencode/core/schema"
import { SessionExecution } from "@opencode/core/session/execution"
import { SessionInbox } from "@opencode/core/session/inbox"
import { SessionProjector } from "@opencode/core/session/projector"
import { SessionRunner } from "@opencode/core/session/runner/index"
import { SessionSchema } from "@opencode/core/session/schema"
import { SessionTable } from "@opencode/core/session/sql"
import { SessionStore } from "@opencode/core/session/store"
import { SessionWatch } from "@opencode/core/session/watch"
import { LayerNode } from "@opencode/util/effect/layer-node"
import { Context, Deferred, Effect, Exit, Layer, Scope } from "effect"
import { TestClock } from "effect/testing"
import { makeLocationServiceMap } from "./fixture/location-service-map"
import { testEffect } from "./lib/effect"

const it = testEffect(
  AppNodeBuilder.build(
    LayerNode.group([Database.node, Bus.node, SessionStore.node, SessionInbox.node, SessionProjector.node, Job.node, KV.node]),
  ),
)

type SessionID = SessionSchema.ID
const id = (value: string) => SessionSchema.ID.make(value)

describe("Session watch", () => {
  it.effect("tells the watcher once when the watched session succeeds, and the watch is gone", () =>
    Effect.gen(function* () {
      const h = yield* harness()
      yield* h.arm()
      yield* h.execution.wake(h.watched)
      yield* h.execution.awaitIdle(h.watched)
      yield* h.execution.awaitIdle(h.watcher)

      const notices = yield* SessionInbox.list(h.db, h.watcher)
      expect(notices).toMatchObject([
        {
          type: "synthetic",
          delivery: "steer",
          payload: {
            text: `<background-result kind="session-watch" sessionID="${h.watched}" state="completed">\nThe session finished its run and is idle.\n</background-result>`,
            metadata: { source: "session.watch", watched: h.watched, state: "completed" },
          },
        },
      ])
      expect(yield* h.watches()).toEqual([])

      // Another run without a new watch tells nobody.
      yield* TestClock.adjust("1 second")
      yield* h.execution.wake(h.watched)
      yield* h.execution.awaitIdle(h.watched)
      expect(yield* SessionInbox.list(h.db, h.watcher)).toHaveLength(1)
    }),
  )

  it.effect("reports a failed run with its error", () =>
    Effect.gen(function* () {
      const h = yield* harness(() =>
        Effect.fail(new AIError({ reason: new TransportError({ message: "Disconnected", transport: "http", operation: "request" }) })),
      )
      yield* h.arm()
      yield* h.execution.wake(h.watched)
      yield* h.execution.awaitIdle(h.watched)
      const notices = yield* SessionInbox.list(h.db, h.watcher)
      expect(notices).toHaveLength(1)
      expect(text(notices[0])).toContain('state="error"')
      expect(text(notices[0])).toContain("Disconnected")
      expect(yield* h.watches()).toEqual([])
    }),
  )

  it.effect("reports a user interruption as cancelled", () =>
    Effect.gen(function* () {
      const started = yield* Deferred.make<void>()
      const released = yield* Deferred.make<void>()
      const h = yield* harness(() => Deferred.succeed(started, undefined).pipe(Effect.andThen(Deferred.await(released))))
      yield* h.arm()
      yield* h.execution.resume(h.watched).pipe(Effect.forkScoped)
      yield* Deferred.await(started)
      expect(yield* h.execution.interrupt(h.watched)).toBe(true)
      yield* h.execution.awaitIdle(h.watched)
      const notices = yield* SessionInbox.list(h.db, h.watcher)
      expect(notices).toHaveLength(1)
      expect(text(notices[0])).toContain('state="cancelled"')
      expect(text(notices[0])).toContain("Interrupted (user)")
      expect(yield* h.watches()).toEqual([])
    }),
  )

  it.effect("a new watch after feedback reports the next run as a second notice", () =>
    Effect.gen(function* () {
      const h = yield* harness()
      yield* h.arm()
      yield* h.execution.wake(h.watched)
      yield* h.execution.awaitIdle(h.watched)
      yield* TestClock.adjust("1 second")
      yield* h.arm()
      yield* h.execution.wake(h.watched)
      yield* h.execution.awaitIdle(h.watched)
      const notices = yield* SessionInbox.list(h.db, h.watcher)
      expect(notices).toHaveLength(2)
      expect(notices[0].id).not.toBe(notices[1].id)
    }),
  )

  it.effect("cancelling a watch leaves the watcher untouched", () =>
    Effect.gen(function* () {
      const h = yield* harness()
      yield* h.arm()
      yield* h.kv.remove(`session-watch:${h.watched}:${h.watcher}`)
      yield* h.execution.wake(h.watched)
      yield* h.execution.awaitIdle(h.watched)
      expect(yield* SessionInbox.list(h.db, h.watcher)).toEqual([])
    }),
  )

  it.effect("after a restart, a session that went idle while the server was down still tells its watcher", () =>
    Effect.gen(function* () {
      const h = yield* harness()
      yield* h.arm()
      yield* h.execution.wake(h.watched)
      yield* h.execution.awaitIdle(h.watched)
      // The notice was admitted but the record removal did not land: the state a crash between the two leaves.
      const notices = yield* SessionInbox.list(h.db, h.watcher)
      expect(notices).toHaveLength(1)
      const watched = yield* h.store.get(h.watched)
      const idle = watched!.time.idle!.epochMilliseconds
      yield* h.kv.set(`session-watch:${h.watched}:${h.watcher}`, { watcher: h.watcher, watched: h.watched, armed: idle - 1 })
      yield* h.recover()
      // Same deterministic notice ID: the replay is the same message, not a second one.
      expect(yield* SessionInbox.list(h.db, h.watcher)).toHaveLength(1)
      expect(yield* h.watches()).toEqual([])
    }),
  )

  it.effect("recovery waits for a suspended session and skips a watch armed after the last idle", () =>
    Effect.gen(function* () {
      const h = yield* harness()
      yield* h.execution.wake(h.watched)
      yield* h.execution.awaitIdle(h.watched)
      yield* h.kv.set(`session-watch:${h.watched}:${h.watcher}`, {
        watcher: h.watcher,
        watched: h.watched,
        armed: Date.now() + 60_000,
      })
      // A claimed session with no terminal yet: its run is still owed, so recovery leaves it to the settle hook.
      const suspended = id("ses_watch_suspended")
      yield* h.seed([suspended], { time_suspended: Date.now() })
      yield* h.kv.set(`session-watch:${suspended}:${h.watcher}`, { watcher: h.watcher, watched: suspended, armed: 0 })
      yield* h.recover()
      expect(yield* SessionInbox.list(h.db, h.watcher)).toEqual([])
      expect((yield* h.watches()).map((watch) => watch.watched)).toEqual([suspended, h.watched])
    }),
  )
})

function text(item: SessionInbox.Info | undefined) {
  return item?.type === "synthetic" ? item.payload.text : ""
}

/** Two unrelated sessions, a stubbed runner, and the local execution layer the settle hook lives in. */
const harness = Effect.fnUntraced(function* (
  drain: (input: Parameters<SessionRunner.Interface["drain"]>[0]) => Effect.Effect<void, SessionRunner.RunError> = () =>
    Effect.void,
) {
  const database = yield* Database.Service
  const bus = yield* Bus.Service
  const store = yield* SessionStore.Service
  const jobs = yield* Job.Service
  const inbox = yield* SessionInbox.Service
  const kv = yield* KV.Service
  const watcher = id("ses_watch_watcher")
  const watched = id("ses_watch_watched")
  yield* database.db
    .insert(ProjectTable)
    .values({ id: Project.ID.global, worktree: AbsolutePath.make("/project"), sandboxes: [] })
    .onConflictDoNothing()
    .run()
    .pipe(Effect.orDie)
  const seed = (ids: readonly SessionID[], values: { time_suspended?: number } = {}) =>
    database.db
      .insert(SessionTable)
      .values(
        ids.map((sessionID) => ({
          id: sessionID,
          project_id: Project.ID.global,
          slug: sessionID,
          directory: "/project",
          title: sessionID,
          version: "test",
          ...values,
        })),
      )
      .run()
      .pipe(Effect.orDie)
  yield* seed([watcher, watched])
  const runner = Layer.succeed(
    SessionRunner.Service,
    SessionRunner.Service.of({ drain: (input) => drain(input).pipe(Effect.as(SessionRunner.DrainResult.Complete())) }),
  )
  const locations = Layer.effect(
    LocationServiceMap.Service,
    makeLocationServiceMap(
      () =>
        // oxlint-disable-next-line typescript-eslint/no-unsafe-type-assertion
        runner as unknown as Layer.Layer<LocationServices, FileSystem.DirectoryNotFoundError>,
    ),
  )
  const scope = yield* Scope.make()
  yield* Effect.addFinalizer(() => Scope.close(scope, Exit.void))
  const context = yield* Layer.buildWithScope(
    SessionExecution.layer.pipe(
      Layer.provide(Layer.succeed(Database.Service, database)),
      Layer.provide(Layer.succeed(Bus.Service, bus)),
      Layer.provide(Layer.succeed(SessionStore.Service, store)),
      Layer.provide(Layer.succeed(SessionInbox.Service, inbox)),
      Layer.provide(Layer.succeed(Job.Service, jobs)),
      Layer.provide(Layer.succeed(KV.Service, kv)),
      Layer.provide(AppNodeBuilder.build(Instance.node, [LocationServiceMap.node.replace(locations)]).pipe(Layer.fresh)),
    ),
    scope,
  )
  const execution = Context.get(context, SessionExecution.Service)
  const watches = SessionWatch.make({ kv, store, inbox, wake: execution.wake, suspended: store.listSuspended() })
  return {
    db: database.db,
    kv,
    store,
    watcher,
    watched,
    execution,
    seed,
    arm: () => watches.arm(watcher, watched),
    watches: () => watches.list(watcher),
    recover: () => watches.recover(),
  }
})
