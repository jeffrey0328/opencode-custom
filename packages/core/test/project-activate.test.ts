import { describe, expect } from "bun:test"
import fs from "fs/promises"
import path from "path"
import { Effect, Exit, Fiber, Layer, Scope, Tracer } from "effect"
import { Agent } from "@opencode/schema/agent"
import { SessionID } from "@opencode/schema/session-id"
import { SessionMessage } from "@opencode/schema/session-message"
import { Bus } from "@opencode/core/bus"
import { Database } from "@opencode/core/database/database"
import { AppNodeBuilder } from "@opencode/core/effect/app-node-builder"
import { Location } from "@opencode/core/location"
import { LocationLifecycle } from "@opencode/core/location-lifecycle"
import { Project } from "@opencode/core/project"
import { ProjectTable } from "@opencode/core/project/sql"
import { AbsolutePath, NonNegativeInt } from "@opencode/core/schema"
import { SessionEvent } from "@opencode/core/session/event"
import { LayerNode } from "@opencode/util/effect/layer-node"
import { Global } from "@opencode/util/global"
import { tempGlobalLayer } from "./fixture/global"
import { tmpdirScoped } from "./fixture/tmpdir"
import { testEffect } from "./lib/effect"

const it = testEffect(Layer.empty)

function spanRecorder() {
  const spans: Array<{ readonly span: Tracer.NativeSpan; readonly fiberID: number | undefined }> = []
  const tracer = Tracer.make({
    span(options) {
      const span = new Tracer.NativeSpan(options)
      spans.push({ span, fiberID: Fiber.getCurrent()?.id })
      return span
    },
  })
  return {
    tracer,
    activateSpans: () => spans.filter((entry) => entry.span.name === "Project.activate"),
  }
}

// One Location's lifecycle, standing on a Project clock the test moves.
const lifecycle = (directory: AbsolutePath, now: () => number, database: typeof Database.node = Database.node) =>
  AppNodeBuilder.build(
    LayerNode.group([Bus.node, Database.node, Project.node, Location.node, LocationLifecycle.node]),
    [
      Global.node.replace(tempGlobalLayer),
      Database.node.replace(database),
      Location.node.replace(Location.boundNode(Location.Ref.make({ directory }))),
      Project.node.replace(Project.configured({ now })),
    ],
  )

describe("Project activity", () => {
  it.effect("stays lazy and skips spans and forks on throttled repeats", () =>
    Effect.gen(function* () {
      const { tracer, activateSpans } = spanRecorder()
      let currentNow = 100_000
      const layer = AppNodeBuilder.build(LayerNode.group([Database.node, Bus.node, Project.node]), [
        Global.node.replace(tempGlobalLayer),
        Project.node.replace(Project.configured({ now: () => currentNow })),
      ])

      yield* Effect.gen(function* () {
        const callerID = Fiber.getCurrent()?.id
        const db = (yield* Database.Service).db
        const project = yield* Project.Service
        const forkScope = yield* Scope.make()
        const id = Project.ID.make("proj_throttled")
        yield* db
          .insert(ProjectTable)
          .values({
            id,
            worktree: AbsolutePath.make("/repo"),
            sandboxes: [],
            time_created: 1,
            time_updated: 1,
            time_active: 1,
          })
          .run()

        // Building the effect without executing it must not consume the throttle window.
        const unused = project.activate(id)
        expect(unused).toBeDefined()

        for (let i = 0; i < 25; i++) {
          yield* project.activate(id, { forkIn: forkScope })
        }
        yield* Effect.yieldNow
        yield* Scope.close(forkScope, Exit.void)
        expect(activateSpans()).toHaveLength(1)
        expect(activateSpans()[0]?.fiberID).not.toBe(callerID)
        expect((yield* project.list())[0]?.time.active).toBe(100_000)

        currentNow += Project.ACTIVATE_INTERVAL - 1
        yield* project.activate(id)
        expect((yield* project.list())[0]?.time.active).toBe(100_000)

        currentNow += 1
        for (let i = 0; i < 10; i++) {
          yield* project.activate(id)
        }
        expect((yield* project.list())[0]?.time.active).toBe(100_000 + Project.ACTIVATE_INTERVAL)
      }).pipe(Effect.provideService(Tracer.Tracer, tracer), Effect.provide(layer))

      expect(activateSpans()).toHaveLength(2)
    }),
  )

  it.effect("ignores other traffic and throttles durable session work", () =>
    Effect.gen(function* () {
      const { tracer, activateSpans } = spanRecorder()
      let currentNow = 200_000
      const target = Location.Ref.make({ directory: AbsolutePath.make("/repo/one") })
      const other = Location.Ref.make({ directory: AbsolutePath.make("/repo/two") })
      const layer = lifecycle(target.directory, () => currentNow)

      yield* Effect.gen(function* () {
        const bus = yield* Bus.Service
        const sessionID = SessionID.make("ses_test123456")
        const messageID = SessionMessage.ID.make("msg_test123456")
        const started = { sessionID }

        // Starting the Location records no activity of its own.
        expect(activateSpans()).toHaveLength(0)

        // Stream fragments and another Location's events are not activity here.
        for (let i = 0; i < 10; i++) {
          yield* bus.publish(
            SessionEvent.Text.Delta,
            { sessionID, assistantMessageID: messageID, ordinal: NonNegativeInt.make(0), delta: "hi" },
            { location: target },
          )
          yield* bus.publish(
            SessionEvent.AgentSelected,
            { sessionID, agent: Agent.ID.make("build") },
            { location: other },
          )
        }
        yield* Effect.yieldNow
        expect(activateSpans()).toHaveLength(0)

        yield* bus.publish(SessionEvent.Execution.Started, started, { location: target })
        yield* Effect.yieldNow
        expect(activateSpans()).toHaveLength(1)

        for (let i = 0; i < 10; i++) {
          yield* bus.publish(SessionEvent.Execution.Started, started, { location: target })
        }
        yield* Effect.yieldNow
        expect(activateSpans()).toHaveLength(1)

        currentNow += Project.ACTIVATE_INTERVAL
        yield* bus.publish(SessionEvent.Execution.Started, started, { location: target })
        yield* Effect.yieldNow
      }).pipe(Effect.provide(layer), Effect.provideService(Tracer.Tracer, tracer))

      expect(activateSpans()).toHaveLength(2)
    }),
  )

  it.effect("does not record activity for a viewed watermark", () =>
    Effect.gen(function* () {
      let currentNow = 300_000
      const target = Location.Ref.make({ directory: AbsolutePath.make("/repo/viewed") })
      const layer = lifecycle(target.directory, () => currentNow)

      yield* Effect.gen(function* () {
        const bus = yield* Bus.Service
        const project = yield* Project.Service
        const db = (yield* Database.Service).db
        const sessionID = SessionID.make("ses_viewed12345")
        yield* db
          .insert(ProjectTable)
          .values({
            id: (yield* Location.Service).project.id,
            worktree: target.directory,
            sandboxes: [],
            time_created: 1,
            time_updated: 1,
            time_active: 1,
          })
          .run()

        // Reading a conversation is not activity, even outside the throttle window.
        currentNow += Project.ACTIVATE_INTERVAL
        yield* bus.publish(SessionEvent.Viewed, { sessionID, idle: 1 }, { location: target })
        yield* Effect.yieldNow
        expect((yield* project.list())[0]?.time.active).toBe(1)

        // A new message is, and so is an execution.
        currentNow += Project.ACTIVATE_INTERVAL
        yield* bus.publish(
          SessionEvent.InboxEnqueued,
          {
            sessionID,
            inboxID: SessionMessage.ID.make("msg_viewed12345"),
            item: { type: "user", payload: { text: "Continue" }, delivery: "steer" },
          },
          { location: target },
        )
        yield* Effect.yieldNow
        expect((yield* project.list())[0]?.time.active).toBe(currentNow)

        currentNow += Project.ACTIVATE_INTERVAL
        yield* bus.publish(SessionEvent.Execution.Started, { sessionID }, { location: target })
        yield* Effect.yieldNow
        expect((yield* project.list())[0]?.time.active).toBe(currentNow)
      }).pipe(Effect.provide(layer))
    }),
  )

  it.live("registers a resolved directory without recording activity for it", () =>
    Effect.gen(function* () {
      const tmp = yield* tmpdirScoped()
      const directory = path.join(tmp.path, "project")
      yield* Effect.promise(() => fs.mkdir(directory))
      const database = Database.configured({ path: path.join(tmp.path, "test.sqlite") })
      let currentNow = 500_000
      const layer = () => lifecycle(AbsolutePath.make(directory), () => currentNow, database)

      // Resolving a directory registers its Project.
      const registered = yield* Effect.gen(function* () {
        return (yield* (yield* Project.Service).list())[0]
      }).pipe(Effect.provide(layer()), Effect.scoped)
      expect(registered?.canonical).toBe(
        AbsolutePath.make(yield* Effect.promise(() => fs.realpath(directory))),
      )

      // Resolving it again later leaves the Project's activity where it was.
      currentNow += Project.ACTIVATE_INTERVAL
      yield* Effect.gen(function* () {
        const project = yield* Project.Service
        expect((yield* project.list()).map((item) => [item.id, item.time.active])).toEqual([
          [registered?.id, registered?.time.active],
        ])
      }).pipe(Effect.provide(layer()), Effect.scoped)
    }),
  )
})
