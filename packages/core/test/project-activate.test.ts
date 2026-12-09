import { describe, expect } from "bun:test"
import fs from "fs/promises"
import path from "path"
import { DateTime, Deferred, Effect, Exit, Fiber, Layer, Scope, Stream, Tracer } from "effect"
import { LanguageModel } from "@opencode/ai/effect"
import { OpenAIChat } from "@opencode/ai/protocols/openai-chat"
import { TestLLM } from "@opencode/ai/testing"
import { Browser } from "@opencode/plugin-browser/rpc"
import { Agent } from "@opencode/schema/agent"
import { SessionID } from "@opencode/schema/session-id"
import { SessionMessage } from "@opencode/schema/session-message"
import { Bus } from "@opencode/core/bus"
import { Database } from "@opencode/core/database/database"
import { AppNodeBuilder } from "@opencode/core/effect/app-node-builder"
import { LayerNodePlatform } from "@opencode/core/effect/app-node-platform"
import { Watcher } from "@opencode/core/filesystem/watcher"
import { Job } from "@opencode/core/job"
import { Location } from "@opencode/core/location"
import { LocationLifecycle } from "@opencode/core/location-lifecycle"
import { LocationServiceMap } from "@opencode/core/location-service-map"
import { Model } from "@opencode/core/model"
import { Plugin } from "@opencode/core/plugin"
import { Project } from "@opencode/core/project"
import { ProjectTable } from "@opencode/core/project/sql"
import { Provider } from "@opencode/core/provider"
import { Rpc } from "@opencode/core/rpc"
import { AbsolutePath, NonNegativeInt } from "@opencode/core/schema"
import { Session } from "@opencode/core/session"
import { SessionEvent } from "@opencode/core/session/event"
import { SessionRunnerModel } from "@opencode/core/session/runner/model"
import { Skill } from "@opencode/core/skill"
import { LayerNode } from "@opencode/util/effect/layer-node"
import { Global } from "@opencode/util/global"
import { tempGlobalLayer } from "./fixture/global"
import { offlineModels } from "./fixture/models"
import { tmpdirScoped } from "./fixture/tmpdir"
import { eventually } from "./lib/eventually"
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

  it.effect("does not record activity for a viewed watermark or a permission change", () =>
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

        // Nor is the permission change a client writes when it attaches to the conversation.
        currentNow += Project.ACTIVATE_INTERVAL
        yield* bus.publish(
          SessionEvent.Permissions,
          { sessionID, permissions: [{ action: "browser", resource: "*", effect: "allow" }] },
          { location: target },
        )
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

// A conversation that really ran: the session, its runner, its Location and its plugins are the server's own
// services, so opening it below reads, publishes and attaches what the desktop app does for a conversation it shows.
const llmLayer = TestLLM.testLayer({ fallback: TestLLM.text("Done", "done") })
let currentNow = Date.now()
const conversation = testEffect(
  Layer.merge(
    llmLayer,
    AppNodeBuilder.build(LayerNode.group([Session.node, Job.node, LocationServiceMap.node, Project.node]), [
      Global.node.replace(tempGlobalLayer),
      offlineModels,
      Watcher.node.replace(Watcher.configured({ enabled: false })),
      LayerNodePlatform.aiClient.replace(llmLayer),
      SessionRunnerModel.node.replace(
        Layer.succeed(SessionRunnerModel.Service, {
          select: (session) => Effect.fail(new SessionRunnerModel.ModelNotSelectedError({ sessionID: session.id })),
          resolve: () =>
            Effect.succeed(
              SessionRunnerModel.resolved(
                LanguageModel.make({ id: "model", provider: "test", route: OpenAIChat.route }),
                {
                  capabilities: { tools: false, input: ["text"], output: ["text"] },
                  cost: [],
                  limit: { context: 200_000, output: 32_000 },
                },
              ),
            ),
        }),
      ),
      Project.node.replace(Project.configured({ now: () => currentNow })),
    ]),
  ),
)

describe("a completed conversation", () => {
  conversation.live("keeps its project's place and its own when opened, until a new prompt runs in it", () =>
    Effect.gen(function* () {
      const tmp = yield* tmpdirScoped()
      const sessions = yield* Session.Service
      const locations = yield* LocationServiceMap.Service
      const projects = yield* Project.Service
      const run = (name: string) =>
        Effect.gen(function* () {
          const directory = path.join(tmp.path, name)
          yield* Effect.promise(() => fs.mkdir(directory))
          const session = yield* sessions.create({
            location: { directory: AbsolutePath.make(directory) },
            agent: Agent.ID.make("build"),
            title: name,
            model: Model.Ref.make({ id: Model.ID.make("model"), providerID: Provider.ID.make("test") }),
          })
          yield* sessions.prompt({ sessionID: session.id, text: "Finish the report" })
          yield* sessions.wait(session.id)
          return session
        })

      const opened = yield* run("opened")
      // A minute on, a conversation runs to completion in another project.
      currentNow += Project.ACTIVATE_INTERVAL
      const recent = yield* run("recent")
      // What the lists order by: the Projects by activity, the two conversations by their last update.
      const recency = Effect.gen(function* () {
        const info = yield* sessions.get(opened.id)
        return {
          projects: (yield* projects.list()).map((project) => project.id),
          opened: DateTime.toEpochMillis(info.time.updated),
          viewed: info.time.viewed !== undefined,
          recent: DateTime.toEpochMillis((yield* sessions.get(recent.id)).time.updated),
        }
      })
      const before = yield* recency
      expect(before.projects).toEqual([recent.projectID, opened.projectID])
      expect(before.viewed).toBe(false)
      expect(before.opened).toBeLessThan(before.recent)

      // Another minute passes and the opened conversation's Location goes cold, as it does after an hour without
      // a request. Opening it reads the session, reports it viewed, then resolves its directory for the
      // location-scoped reads: the plugin RPC and the inventories.
      currentNow += Project.ACTIVATE_INTERVAL
      yield* locations.invalidate(opened.location)
      yield* sessions.get(opened.id)
      yield* sessions.inbox(opened.id)
      const idle = (yield* sessions.get(opened.id)).time.idle

      if (idle === undefined) return yield* Effect.die(new Error("A finished run leaves an idle time"))

      yield* sessions.view({ sessionID: opened.id, idle: DateTime.toEpochMillis(idle) })
      const location = LocationServiceMap.Service.get(opened.location)
      yield* Plugin.Service.use((plugins) => plugins.awaitActivation).pipe(Effect.provide(location))
      yield* Rpc.Service.use((rpc) => rpc.call("opencode.goal", "get", { sessionID: opened.id })).pipe(
        Effect.provide(location),
      )
      yield* Skill.Service.use((skill) => skill.list()).pipe(Effect.provide(location))
      // The desktop app's browser plugin then attaches to the conversation it shows. That grants the session its
      // browser rules, and revokes them once more when the window stops showing it.
      yield* Effect.gen(function* () {
        const rpc = (yield* Rpc.Service).client(Browser.Definition)
        const attached = yield* Deferred.make<void>()
        yield* rpc.events.subscribe("control").pipe(
          Stream.runForEach((event) =>
            event.data.type === "attached" ? Deferred.succeed(attached, undefined) : Effect.void,
          ),
          Effect.forkScoped({ startImmediately: true }),
        )
        const attachment = yield* rpc
          .attach({ sessionID: opened.id, connectionID: "desktop-window", version: 4 })
          .pipe(Effect.forkScoped)
        yield* Deferred.await(attached).pipe(Effect.timeout("10 seconds"))
        expect((yield* sessions.get(opened.id)).permissions).toEqual([
          { action: "browser", resource: "*", effect: "allow" },
          { action: "skill", resource: "browser", effect: "allow" },
        ])
        yield* Fiber.interrupt(attachment)
        yield* eventually(
          sessions.get(opened.id),
          (info) => !(info.permissions ?? []).some((rule) => rule.action === "browser"),
        )
      }).pipe(Effect.provide(location), Effect.scoped)
      // An activation forks its write; let it land before reading.
      yield* Effect.yieldNow

      // The view and the permission changes were recorded, and none of it is activity: the project keeps its
      // place behind the more recent one, and the conversation stays older than the one that ran after it.
      expect(yield* recency).toEqual({ ...before, viewed: true })

      // A new prompt in the opened conversation is activity for both.
      currentNow += Project.ACTIVATE_INTERVAL
      yield* sessions.prompt({ sessionID: opened.id, text: "Continue" })
      yield* sessions.wait(opened.id)
      const after = yield* recency
      expect(after.projects).toEqual([opened.projectID, recent.projectID])
      expect(after.recent).toBe(before.recent)
      expect(after.opened).toBeGreaterThan(after.recent)
    }))
})
