import { describe, expect, test } from "bun:test"
import { Cause, Deferred, Effect, Fiber, Layer, Schema } from "effect"
import { Agent } from "@opencode/core/agent"
import { Config } from "@opencode/core/config"
import { Database } from "@opencode/core/database/database"
import { Document, Info } from "@opencode/schema/config"
import { ConfigPolicy } from "@opencode/schema/config/policy"
import { AppNodeBuilder } from "@opencode/core/effect/app-node-builder"
import { LayerNode } from "@opencode/util/effect/layer-node"
import path from "node:path"
import { Bus } from "@opencode/core/bus"
import { Environment } from "@opencode/core/environment/index"
import { Location } from "@opencode/core/location"
import { Machines } from "@opencode/core/machine/machines"
import { Workspace } from "@opencode/core/workspace"
import { Permission } from "@opencode/core/permission"
import { PermissionTable, SessionPermissionTable } from "@opencode/core/permission/sql"
import { PermissionSaved } from "@opencode/core/permission/saved"
import { PluginHooks } from "@opencode/core/plugin/hooks"
import { Project } from "@opencode/core/project"
import { ProjectTable } from "@opencode/core/project/sql"
import { AbsolutePath } from "@opencode/core/schema"
import { Session } from "@opencode/core/session"
import { SessionTable } from "@opencode/core/session/sql"
import { SessionStore } from "@opencode/core/session/store"
import { ShellParse } from "@opencode/core/shell/parse"
import { ShellPermissions } from "@opencode/core/shell/permissions"
import { Tool } from "@opencode/core/tool"
import { Wildcard } from "@opencode/core/util/wildcard"
import { eq } from "drizzle-orm"
import { location } from "./fixture/location"
import { makeWorker } from "./fixture/machine-worker"
import { tmpdirScoped } from "./fixture/tmpdir"
import { testEffect } from "./lib/effect"

const current = Layer.succeed(
  Location.Service,
  Location.Service.of(location({ directory: AbsolutePath.make("/project") })),
)
const configTest = Config.testLayer()
const it = testEffect(
  Layer.merge(
    AppNodeBuilder.build(
      LayerNode.group([
        Database.node,
        Bus.node,
        SessionStore.node,
        PermissionSaved.node,
        Agent.node,
        PluginHooks.node,
        Permission.node,
      ]),
      [Location.node.replace(current), Config.node.replace(configTest)],
    ),
    configTest,
  ),
)

const decodeConfig = Schema.decodeUnknownSync(Info)
const setPolicies = (...policies: ConfigPolicy.Info[]) =>
  Effect.gen(function* () {
    const config = yield* Config.Test
    yield* config.setEntries(
      policies.length ? [new Document({ type: "document", info: decodeConfig({ policies }) })] : [],
    )
  })

function setup(rules: Permission.Ruleset = [], sessionID = Session.ID.make("ses_test")) {
  return Effect.gen(function* () {
    const { db } = yield* Database.Service
    yield* db
      .insert(ProjectTable)
      .values({ id: Project.ID.global, worktree: AbsolutePath.make("/project"), sandboxes: [] })
      .onConflictDoNothing()
      .run()
      .pipe(Effect.orDie)
    yield* db
      .insert(SessionTable)
      .values({
        id: sessionID,
        project_id: Project.ID.global,
        slug: "test",
        directory: "/project",
        title: "test",
        version: "test",
        agent: Agent.ID.make("test"),
      })
      .onConflictDoNothing()
      .run()
      .pipe(Effect.orDie)
    yield* setRules(rules)
    yield* setPolicies()
  })
}

function setRules(rules: Permission.Ruleset) {
  return Effect.gen(function* () {
    const agents = yield* Agent.Service
    yield* agents.transform((editor) =>
      editor.update(Agent.ID.make("test"), (agent) => {
        agent.permissions = [...rules]
      }),
    )
  })
}

function assertion(input: Partial<Permission.AssertInput> = {}) {
  return {
    id: Permission.ID.create("per_test"),
    sessionID: Session.ID.make("ses_test"),
    action: "read",
    resources: ["src/index.ts"],
    ...input,
  } satisfies Permission.AssertInput
}

function waitForRequest(input: Partial<Permission.AssertInput> = {}) {
  return Effect.gen(function* () {
    const value = assertion(input)
    const service = yield* Permission.Service
    const bus = yield* Bus.Service
    const asked = yield* Deferred.make<Permission.Request>()
    const unsubscribe = yield* bus.listen((event) => {
      if (event.type !== Permission.Event.Asked.type) return Effect.void
      const request = event.data as Permission.Request
      return request.id === value.id ? Deferred.succeed(asked, request).pipe(Effect.asVoid) : Effect.void
    })
    yield* Effect.addFinalizer(() => unsubscribe)
    const fiber = yield* service.assert(value).pipe(Effect.forkScoped)
    const request = yield* Deferred.await(asked)
    return { service, fiber, request }
  })
}

function approveForSession(input: Partial<Permission.AssertInput> = {}) {
  return Effect.gen(function* () {
    const { service, fiber, request } = yield* waitForRequest({ save: ["src/*"], ...input })
    yield* service.reply({ requestID: request.id, reply: "session" })
    yield* Fiber.join(fiber)
    return request
  })
}

test("Permission.site saves a web URL's site as written, and only the URL itself when its site isn't plain", () => {
  expect(Permission.site("https://opencode.ai/docs/x?y#z")).toEqual(["https://opencode.ai", "https://opencode.ai/*"])
  expect(Permission.site("HTTPS://OpenCode.ai:8443")).toEqual([
    "HTTPS://OpenCode.ai:8443",
    "HTTPS://OpenCode.ai:8443/*",
  ])
  // URL parsers end the site at a backslash, so this goes to evil.com.
  expect(Permission.site("https://evil.com\\@opencode.ai/x")).toEqual(["https://evil.com", "https://evil.com/*"])
  for (const url of ["https://opencode.ai@evil.com/x", "https://opencode.ai\t.evil.com/", "ftp://opencode.ai/x"])
    expect(Permission.site(url)).toEqual([url])
  for (const url of ["https://*/x", "https://*.com/x", "https://opencode.ai@evil.com/x?y"])
    expect(Permission.site(url)).toEqual([])
})

// The two requests an unanalyzed shell command makes; both carry the command text they were made for.
function commandRequest(action: string, resources: string[], exact: string): Permission.AssertInput {
  return { sessionID: Session.ID.make("ses_test"), action, resources, exact }
}

// A remembered command is its text plus the directory and environment it runs in.
const place = { directory: "/project", environment: "local" }
const shellFor = (command: string, at = place) =>
  commandRequest("shell", [command], ShellPermissions.commandKey({ command, ...at }))
const directoriesFor = (command: string, at = place) =>
  commandRequest("external_directory", ["*"], ShellPermissions.commandKey({ command, ...at }))

// Asks once for a command's shell request, then remembers it through the request's own reply.
function remember(command: string, reply: Permission.Reply = "always", at = place) {
  return Effect.gen(function* () {
    const service = yield* Permission.Service
    const asked = yield* service.ask(shellFor(command, at))
    expect(asked.effect).toBe("ask")
    yield* service.reply({ requestID: asked.id, reply })
  })
}

describe("Permission remembered commands", () => {
  it.effect("a remembered command runs without asking for its shell or directory requests", () =>
    Effect.gen(function* () {
      yield* setup()
      const service = yield* Permission.Service
      yield* remember("echo *")
      expect(yield* service.allows(shellFor("echo *"))).toBe(true)
      expect(yield* service.allows(directoriesFor("echo *"))).toBe(true)
    }),
  )

  it.effect("a session-scoped command is remembered for its own session", () =>
    Effect.gen(function* () {
      yield* setup()
      const service = yield* Permission.Service
      yield* remember("echo session", "session")
      expect(yield* service.allows(shellFor("echo session"))).toBe(true)
      expect(yield* service.allows(directoriesFor("echo session"))).toBe(true)
    }),
  )

  it.effect("the command is saved as its own entry, not as a pattern", () =>
    Effect.gen(function* () {
      yield* setup()
      const saved = yield* PermissionSaved.Service
      yield* remember("echo x")
      const rows = yield* saved.list()
      expect(rows.some((row) => row.resource.endsWith(': "echo x"'))).toBe(true)
      expect(rows.map((row) => row.resource)).not.toContain("echo *")
    }),
  )

  it.effect("approving a command with wildcard characters never widens to other commands", () =>
    Effect.gen(function* () {
      yield* setup()
      const service = yield* Permission.Service
      yield* remember("echo *")
      yield* remember("ls ?")
      expect(yield* service.allows(shellFor("echo *"))).toBe(true)
      expect(yield* service.allows(shellFor("ls ?"))).toBe(true)
      for (const other of ["echo other", "echo ?", "echo *x", "echo"]) {
        expect(yield* service.allows(shellFor(other))).toBe(false)
        expect(yield* service.allows(directoriesFor(other))).toBe(false)
      }
      for (const other of ["ls a", "ls ??", "ls"]) {
        expect(yield* service.allows(shellFor(other))).toBe(false)
        expect(yield* service.allows(directoriesFor(other))).toBe(false)
      }
    }),
  )

  it.effect("a case difference is a different command", () =>
    Effect.gen(function* () {
      yield* setup()
      const service = yield* Permission.Service
      yield* remember("git STATUS")
      expect(yield* service.allows(shellFor("git STATUS"))).toBe(true)
      expect(yield* service.allows(shellFor("git status"))).toBe(false)
      expect(yield* service.allows(directoriesFor("git status"))).toBe(false)
      expect(yield* service.allows(shellFor("GIT STATUS"))).toBe(false)
    }),
  )

  it.effect("a backslash and a slash are different commands", () =>
    Effect.gen(function* () {
      yield* setup()
      const service = yield* Permission.Service
      yield* remember("type a\\b")
      expect(yield* service.allows(shellFor("type a\\b"))).toBe(true)
      expect(yield* service.allows(shellFor("type a/b"))).toBe(false)
      expect(yield* service.allows(directoriesFor("type a/b"))).toBe(false)
    }),
  )

  it.effect("one character different from a remembered command is asked again", () =>
    Effect.gen(function* () {
      yield* setup()
      const service = yield* Permission.Service
      yield* remember("echo x")
      expect(yield* service.allows(shellFor("echo x"))).toBe(true)
      expect(yield* service.allows(shellFor("echo y"))).toBe(false)
      expect(yield* service.allows(shellFor("echo xx"))).toBe(false)
      expect(yield* service.allows(shellFor("echo x "))).toBe(false)
    }),
  )

  it.effect("another command still asks for its directories", () =>
    Effect.gen(function* () {
      yield* setup()
      const service = yield* Permission.Service
      yield* remember("echo x")
      expect(yield* service.allows(directoriesFor("echo x"))).toBe(true)
      expect((yield* service.ask(directoriesFor("echo y"))).effect).toBe("ask")
      expect((yield* service.ask(shellFor("echo y"))).effect).toBe("ask")
    }),
  )

  it.effect("the same command in another directory asks again", () =>
    Effect.gen(function* () {
      yield* setup()
      const service = yield* Permission.Service
      yield* remember("echo x")
      const elsewhere = { directory: "/elsewhere", environment: "local" }
      expect(yield* service.allows(shellFor("echo x"))).toBe(true)
      expect(yield* service.allows(shellFor("echo x", elsewhere))).toBe(false)
      expect(yield* service.allows(directoriesFor("echo x", elsewhere))).toBe(false)
    }),
  )

  it.effect("the same command on another environment asks again", () =>
    Effect.gen(function* () {
      yield* setup()
      const service = yield* Permission.Service
      yield* remember("echo x")
      const remote = { directory: "/project", environment: "wrk_other" }
      expect(yield* service.allows(shellFor("echo x"))).toBe(true)
      expect(yield* service.allows(shellFor("echo x", remote))).toBe(false)
      expect(yield* service.allows(directoriesFor("echo x", remote))).toBe(false)
    }),
  )

  it.effect("the saved entry reads as the command, its directory and its environment", () =>
    Effect.gen(function* () {
      yield* setup()
      const saved = yield* PermissionSaved.Service
      yield* remember("echo x")
      const row = (yield* saved.list()).find((item) => item.resource.includes("echo x"))
      expect(row?.resource).toBe(ShellPermissions.commandKey({ command: "echo x", ...place }))
      expect(row?.resource).toContain("/project")
      expect(row?.resource).toContain("local")
    }),
  )

  it.effect("a configured deny still wins over a remembered command", () =>
    Effect.gen(function* () {
      yield* setup()
      const service = yield* Permission.Service
      yield* remember("echo x")
      expect(yield* service.allows(directoriesFor("echo x"))).toBe(true)
      yield* setRules([
        { action: "shell", resource: "echo x", effect: "deny" },
        { action: "external_directory", resource: "*", effect: "deny" },
      ])
      expect((yield* service.ask(shellFor("echo x"))).effect).toBe("deny")
      expect((yield* service.ask(directoriesFor("echo x"))).effect).toBe("deny")
    }),
  )
})

describe("Permission.isActionDenied", () => {
  const rule = (action: string, resource: string, effect: Permission.Rule["effect"]): Permission.Rule => ({
    action,
    resource,
    effect,
  })

  test("never reports an action as denied when evaluate leaves a resource reachable", () => {
    const cases = [
      { action: "skill", witness: "any", rulesets: [[]] },
      { action: "bash", witness: "abc", rulesets: [[rule("bash", "?", "deny")]] },
      {
        action: "skill",
        witness: "browser",
        rulesets: [[rule("skill", "*", "deny"), rule("skill", "browser", "ask")]],
      },
      {
        action: "bash",
        witness: "abcde",
        rulesets: [[rule("bash", "*", "deny"), rule("bash", "ab*", "allow"), rule("bash", "ab?", "deny")]],
      },
      {
        action: "skill",
        witness: "browser",
        rulesets: [[rule("skill", "*", "deny"), rule("skill", "browser", "deny")], [rule("skill", "browser", "allow")]],
      },
    ]

    for (const item of cases) {
      expect(Permission.evaluate(item.action, item.witness, ...item.rulesets).effect).not.toBe("deny")
      expect(Permission.isActionDenied(item.action, ...item.rulesets)).toBe(false)
    }
  })

  test("reports an action as denied when a blanket deny is only followed by narrow denies", () => {
    const cases = [
      {
        action: "skill",
        rules: [rule("skill", "*", "deny"), rule("browser", "*", "deny"), rule("skill", "browser", "deny")],
      },
      { action: "shell", rules: [rule("*", "*", "deny"), rule("shell", "git *", "deny")] },
      { action: "skill", rules: [rule("skill", "browser", "allow"), rule("skill", "*", "deny")] },
    ]

    for (const item of cases) {
      expect(Permission.isActionDenied(item.action, item.rules)).toBe(true)
    }
  })

  test("composes override and fallback with sound algebraic laws", () => {
    const base = Permission.Policy.fromRules([
      rule("read", "*", "ask"),
      rule("read", ".env", "deny"),
      rule("read", "README.md", "allow"),
    ])
    const withSaved = Permission.Policy.fallback(base, Permission.Policy.fromRules([rule("read", "*", "allow")]))

    // fallback settles ask, never overrides deny or allow
    expect(Permission.Policy.evaluate(withSaved, "read", "src/index.ts").effect).toBe("allow")
    expect(Permission.Policy.evaluate(withSaved, "read", ".env").effect).toBe("deny")
    expect(Permission.Policy.evaluate(withSaved, "read", "README.md").effect).toBe("allow")

    // evaluateAll follows the deny > ask > allow lattice
    expect(Permission.Policy.evaluateAll(base, "read", ["README.md", "src/index.ts"])).toBe("ask")
    expect(Permission.Policy.evaluateAll(base, "read", ["README.md", ".env"])).toBe("deny")
    expect(Permission.Policy.evaluateAll(withSaved, "read", ["README.md", "src/index.ts"])).toBe("allow")

    // fallback left/right identity & secondary denial reachability
    const denyAll = Permission.Policy.fromRules([rule("*", "*", "deny")])
    expect(
      Permission.Policy.isActionDenied(Permission.Policy.fallback(Permission.Policy.empty, denyAll), "execute"),
    ).toBe(true)
    expect(
      Permission.Policy.isActionDenied(
        Permission.Policy.fallback(Permission.Policy.fromRules([rule("read", ".env", "deny")]), denyAll),
        "read",
      ),
    ).toBe(true)

    // universal wildcards (**, * *) behave like *
    expect(Permission.Policy.isUniversalPattern("*")).toBe(true)
    expect(Permission.Policy.isUniversalPattern("**")).toBe(true)
    expect(Permission.Policy.isUniversalPattern("* *")).toBe(true)
    expect(Permission.Policy.isUniversalPattern(" *")).toBe(false)
    expect(Permission.Policy.isUniversalPattern("* **")).toBe(false)
    expect(Permission.Policy.scopedRules(Permission.Policy.fromRules([rule("read", "**", "ask")]), "read")).toEqual([])

    // hasDeny ignores overridden denies and unreachable fallback branches
    expect(
      Permission.Policy.hasDeny(
        Permission.Policy.fromRules([rule("*", "*", "deny"), rule("shell", "*", "allow")]),
        "shell",
      ),
    ).toBe(false)
    expect(
      Permission.Policy.hasDeny(
        Permission.Policy.fallback(
          Permission.Policy.fromRules([rule("shell", "*", "allow")]),
          Permission.Policy.fromRules([rule("shell", "*", "deny")]),
        ),
        "shell",
      ),
    ).toBe(false)

    // relevant does not put fallback.secondary after base, and scopedRules drops dead overridden scoped rules
    const fallbackWithDeny = Permission.Policy.fallback(
      Permission.Policy.fromRules([rule("read", ".env", "deny")]),
      Permission.Policy.fromRules([rule("read", "*", "allow")]),
    )
    expect(Permission.evaluate("read", ".env", Permission.Policy.relevant(fallbackWithDeny, "read")).effect).toBe(
      "deny",
    )
    expect(
      Permission.Policy.scopedRules(
        Permission.Policy.fromRules([rule("read", ".env", "deny"), rule("read", "*", "ask")]),
        "read",
      ),
    ).toEqual([])
  })
})

describe("Permission", () => {
  it.effect("returns the evaluated effect and only queues prompts", () =>
    Effect.gen(function* () {
      yield* setup([{ action: "read", resource: "*", effect: "allow" }])
      const service = yield* Permission.Service
      expect(yield* service.ask(assertion())).toEqual({ id: Permission.ID.create("per_test"), effect: "allow" })
      expect(yield* service.list()).toEqual([])
      yield* setRules([{ action: "read", resource: "*", effect: "deny" }])
      expect(yield* service.ask(assertion())).toEqual({ id: Permission.ID.create("per_test"), effect: "deny" })
      expect(yield* service.list()).toEqual([])
      yield* setRules([])
      expect(yield* service.ask(assertion())).toEqual({ id: Permission.ID.create("per_test"), effect: "ask" })
      expect(yield* service.get(Permission.ID.create("per_test"))).toBeDefined()
    }),
  )

  it.effect("denies when Unattended is empty and an evaluate hook downgrades allow to ask", () =>
    Effect.gen(function* () {
      yield* setup([{ action: "read", resource: "*", effect: "allow" }])
      const hooks = yield* PluginHooks.Service
      const service = yield* Permission.Service
      yield* hooks.register("permission", "evaluate", (event) =>
        Effect.sync(() => {
          event.effect = "ask"
        }),
      )
      const error = yield* service
        .assert(assertion())
        .pipe(Effect.provideService(Permission.Unattended, []), Effect.flip)
      expect(error).toBeInstanceOf(Permission.BlockedError)
    }),
  )

  it.effect("evaluates against an explicit agent", () =>
    Effect.gen(function* () {
      yield* setup([{ action: "read", resource: "*", effect: "allow" }])
      const agents = yield* Agent.Service
      yield* agents.transform((editor) =>
        editor.update(Agent.ID.make("reviewer"), (agent) => {
          agent.permissions.push({ action: "read", resource: "*", effect: "deny" })
        }),
      )
      const service = yield* Permission.Service

      expect(yield* service.ask(assertion())).toMatchObject({ effect: "allow" })
      expect(yield* service.ask(assertion({ agent: Agent.ID.make("reviewer") }))).toMatchObject({ effect: "deny" })
      yield* agents.transform((editor) =>
        editor.update(Agent.ID.make("reviewer"), (agent) => {
          agent.permissions = []
        }),
      )
      expect(yield* service.ask(assertion({ agent: Agent.ID.make("reviewer") }))).toMatchObject({ effect: "ask" })
      expect(yield* service.get(Permission.ID.create("per_test"))).not.toHaveProperty("agent")
    }),
  )

  it.effect("allows and denies from explicit rules without asking", () =>
    Effect.gen(function* () {
      yield* setup([{ action: "read", resource: "*", effect: "allow" }])
      const service = yield* Permission.Service
      yield* service.assert(assertion())
      yield* setRules([{ action: "read", resource: "*", effect: "deny" }])
      const blocked = yield* service.assert(assertion()).pipe(Effect.flip)
      expect(blocked).toBeInstanceOf(Permission.BlockedError)
      expect(yield* service.list()).toEqual([])
    }),
  )

  it.effect("checks for a deny without asking", () =>
    Effect.gen(function* () {
      yield* setup([])
      const service = yield* Permission.Service
      yield* service.assertNotDenied(assertion())
      expect(yield* service.list()).toEqual([])
      yield* setRules([{ action: "read", resource: "*", effect: "deny" }])
      expect(yield* service.assertNotDenied(assertion()).pipe(Effect.flip)).toBeInstanceOf(Permission.BlockedError)
    }),
  )

  it.effect("reports whether a request is already allowed without asking", () =>
    Effect.gen(function* () {
      yield* setup([])
      const service = yield* Permission.Service
      expect(yield* service.allows(assertion())).toBe(false)
      expect(yield* service.list()).toEqual([])
      yield* setRules([{ action: "read", resource: "*", effect: "allow" }])
      expect(yield* service.allows(assertion())).toBe(true)
      yield* setRules([{ action: "read", resource: "*", effect: "deny" }])
      expect(yield* service.allows(assertion())).toBe(false)
    }),
  )

  test("matches Windows rule resources against slash-normalized file access resources", () => {
    const rules: Permission.Ruleset = [
      { action: "external_directory", resource: "C:\\Users\\x\\proj\\*", effect: "allow" },
    ]
    expect(Permission.evaluate("external_directory", "C:/Users/x/proj/src/*", rules).effect).toBe("allow")
    expect(Permission.evaluate("external_directory", "C:/Users/x/other/*", rules).effect).toBe("ask")
  })

  test("matches machine paths with the same rules as local paths", () => {
    const allow = (resource: string): Permission.Ruleset => [{ action: "read", resource, effect: "allow" }]
    const files = process.platform === "darwin" || process.platform === "win32"
    expect(Permission.evaluate("read", "gpu:/work/a", allow("*")).effect).toBe("allow")
    expect(Permission.evaluate("read", "gpu:/work/a", allow("**/work/*")).effect).toBe("allow")
    expect(Permission.evaluate("read", "gpu:/work/a", allow("gpu:/work/*")).effect).toBe("allow")
    expect(Permission.evaluate("read", "gpu:/work/a", allow("gpu:*")).effect).toBe("allow")
    expect(Permission.evaluate("read", "cpu:/work/a", allow("gpu:/work/*")).effect).toBe("ask")
    expect(Permission.evaluate("read", "/work/a", allow("gpu:/work/*")).effect).toBe("ask")
    // The machine's name follows the same letter-case rule as the rest of a file rule.
    expect(Permission.evaluate("read", "gpu:/work/a", allow("GPU:/work/*")).effect).toBe(files ? "allow" : "ask")
    // A bare deny still reaches every machine.
    expect(Permission.evaluate("edit", "gpu:/work/a", [{ action: "*", resource: "*", effect: "deny" }]).effect).toBe(
      "deny",
    )
    // Local paths, drive letters included, match as before, and resources that are not files are untouched.
    expect(Permission.evaluate("read", "/work/a", allow("*")).effect).toBe("allow")
    expect(Permission.evaluate("read", "C:/work/a", allow("*")).effect).toBe("allow")
    expect(Permission.evaluate("read", "C:\\work\\a", allow("C:/work/*")).effect).toBe("allow")
    expect(Permission.evaluate("read", "C:/work/a", allow("**/work/*")).effect).toBe("allow")
    expect(
      Permission.evaluate("shell", "gpu:/bin/x", [{ action: "shell", resource: "*", effect: "allow" }]).effect,
    ).toBe("allow")
  })

  test("matches file rules without case where file systems ignore it by default", () => {
    const rules: Permission.Ruleset = [
      { action: "*", resource: "*", effect: "allow" },
      { action: "edit", resource: ".opencode/*", effect: "ask" },
      { action: "read", resource: "*.env", effect: "deny" },
      { action: "shell", resource: "git push*", effect: "ask" },
    ]
    const files = process.platform === "darwin" || process.platform === "win32"
    expect(Permission.evaluate("edit", ".OPENCODE/plugins/guard.ts", rules).effect).toBe(files ? "ask" : "allow")
    expect(Permission.evaluate("read", "Secrets.ENV", rules).effect).toBe(files ? "deny" : "allow")
    // Commands and other resources keep their case outside Windows.
    expect(Permission.evaluate("shell", "GIT PUSH origin dev", rules).effect).toBe(
      process.platform === "win32" ? "ask" : "allow",
    )
    expect(Wildcard.match(".OPENCODE/x", ".opencode/*", true)).toBe(true)
    expect(Wildcard.match(".OPENCODE/x", ".opencode/*", false)).toBe(false)
    expect(Wildcard.match(".OPENCODE/x", ".opencode/*")).toBe(process.platform === "win32")
  })

  test("matches a Windows machine's file rules without case on any server", () => {
    const rules: Permission.Ruleset = [
      { action: "*", resource: "*", effect: "allow" },
      { action: "read", resource: "win:C:/Windows/*", effect: "deny" },
      { action: "read", resource: "win://server/share/*", effect: "deny" },
      { action: "read", resource: "gpu:/work/*", effect: "deny" },
    ]
    expect(Permission.evaluate("read", "win:c:/windows/win.ini", rules).effect).toBe("deny")
    expect(Permission.evaluate("read", "win://SERVER/Share/x", rules).effect).toBe("deny")
    expect(Permission.evaluate("read", "win:\\\\SERVER\\Share\\x", rules).effect).toBe("deny")
    // Local Windows paths match case-insensitively on any server platform.
    const localWinRules: Permission.Ruleset = [
      { action: "*", resource: "*", effect: "allow" },
      { action: "read", resource: "C:/Users/Alice/*", effect: "deny" },
      { action: "read", resource: "//server/share/*", effect: "deny" },
    ]
    expect(Permission.evaluate("read", "c:/users/alice/secret.txt", localWinRules).effect).toBe("deny")
    expect(Permission.evaluate("read", "C:\\USERS\\ALICE\\secret.txt", localWinRules).effect).toBe("deny")
    expect(Permission.evaluate("read", "//SERVER/Share/x", localWinRules).effect).toBe("deny")
    expect(Permission.evaluate("read", "\\\\SERVER\\Share\\x", localWinRules).effect).toBe("deny")
    // A POSIX machine's paths keep their case where this server's files do.
    expect(Permission.evaluate("read", "gpu:/WORK/a", rules).effect).toBe(
      process.platform === "darwin" || process.platform === "win32" ? "deny" : "allow",
    )
    // POSIX workspace sandboxes stay case-sensitive on every host; Windows sandboxes ignore case.
    for (const action of ["read", "edit", "external_directory"] as const) {
      const sandboxAllow: Permission.Ruleset = [{ action, resource: "wrk_abc:/workspace/secret/*", effect: "allow" }]
      expect(Permission.evaluate(action, "wrk_abc:/workspace/secret/file", sandboxAllow).effect).toBe("allow")
      expect(Permission.evaluate(action, "wrk_abc:/workspace/Secret/file", sandboxAllow).effect).toBe("ask")
    }
    expect(
      Permission.evaluate("read", "wrk_abc:c:/windows/win.ini", [
        { action: "read", resource: "wrk_abc:C:/Windows/*", effect: "deny" },
      ]).effect,
    ).toBe("deny")

    const unprefixed = Permission.Policy.fromRules([{ action: "read", resource: "src/secret.ts", effect: "deny" }])
    expect([
      Permission.Policy.evaluate(unprefixed, "read", "src/SECRET.ts", { caseInsensitive: false }).effect,
      Permission.Policy.evaluate(unprefixed, "read", "src/SECRET.ts", { caseInsensitive: true }).effect,
    ]).toEqual(["ask", "deny"])

    const machineRules = Permission.Policy.fromRules([
      { action: "read", resource: "mac:/Users/x/.ssh/*", effect: "deny" },
      { action: "read", resource: "box:/work/src/*", effect: "deny" },
      { action: "read", resource: "box:/work/src/public/*", effect: "allow" },
      { action: "read", resource: "mac:v2/public/*", effect: "allow" },
    ])
    const machineOptions: Permission.EvaluateOptions = {
      caseInsensitive: false,
      machineCaseInsensitive: (machine) => (machine === "mac" ? true : machine === "box" ? false : undefined),
    }
    expect([
      Permission.Policy.evaluate(machineRules, "read", "mac:/Users/x/.SSH/id_rsa", machineOptions).effect,
      Permission.Policy.evaluate(machineRules, "read", "box:/work/src/PUBLIC/secret.md", machineOptions).effect,
      Permission.Policy.evaluate(machineRules, "read", "mac:v2/PUBLIC/secret.ts", machineOptions).effect,
    ]).toEqual(["deny", "deny", "ask"])
    expect([
      Permission.ignoresCase("read", "mac:*", machineOptions),
      Permission.ignoresCase("read", "box:*", machineOptions),
      Permission.ignoresCase("read", "unknown:/work/a", machineOptions),
    ]).toEqual([true, false, false])
  })

  it.effect("uses each paired machine's reported OS case-sensitivity across connects and transient disconnects", () =>
    Effect.gen(function* () {
      const bareLayer = AppNodeBuilder.build(
        LayerNode.group([Database.node, Machines.node, PermissionSaved.node, Agent.node, Permission.node]),
        [
          Location.node.replace(current),
          Environment.node.replace(Layer.succeed(Environment.Service, Environment.bare())),
        ],
      )
      yield* Effect.gen(function* () {
        yield* setup([
          { action: "read", resource: "mac:/Users/x/.ssh/*", effect: "deny" },
          { action: "read", resource: "box:/work/src/*", effect: "deny" },
          { action: "read", resource: "box:/work/src/public/*", effect: "allow" },
        ])
        // Resolve Permission.Service before workers connect so dynamic lookup (not boot snapshot) is exercised.
        const service = yield* Permission.Service
        const machines = yield* Machines.Service
        const pair = (name: string, os: "darwin" | "linux", home: string) =>
          Effect.gen(function* () {
            const id = yield* machines.add(name)
            const worker = yield* makeWorker({ connect: (c) => machines.connect(id, c) }, undefined, { os, home })
            yield* worker.restore
            return worker
          })
        const macWorker = yield* pair("mac", "darwin", "/Users/x")
        yield* pair("box", "linux", "/home/x")

        expect((yield* service.ask(assertion({ resources: ["mac:/Users/x/.SSH/id_rsa"] }))).effect).toBe("deny")
        yield* macWorker.cut
        expect((yield* service.ask(assertion({ resources: ["mac:/Users/x/.SSH/id_rsa"] }))).effect).toBe("deny")
        expect((yield* service.ask(assertion({ resources: ["box:/work/src/public/readme.md"] }))).effect).toBe("allow")
        expect((yield* service.ask(assertion({ resources: ["box:/work/src/PUBLIC/secret.md"] }))).effect).toBe("deny")

        const sandboxOpts = (win: boolean) =>
          Permission.evaluateOptions.pipe(
            Effect.provideService(
              Environment.Service,
              Environment.workspace(Workspace.ID.make("wrk_1"), {
                ...Environment.makeMemoryDriver(),
                ...(win ? { options: { path: path.win32 } } : {}),
              }),
            ),
          )
        expect([yield* sandboxOpts(false), yield* sandboxOpts(true)]).toEqual([
          { caseInsensitive: false },
          { caseInsensitive: true },
        ])
      }).pipe(Effect.provide(bareLayer))
    }),
  )

  for (const action of ["read", "edit", "external_directory"]) {
    it.effect(`asks for machine-specific ${action} rules`, () =>
      Effect.gen(function* () {
        yield* setup([
          ...Agent.Info.default(Agent.ID.make("test")).permissions,
          { action, resource: "gpu:*", effect: "ask" },
        ])
        const { service, fiber, request } = yield* waitForRequest({ action, resources: ["gpu:/work/a"] })
        expect(request.resources).toEqual(["gpu:/work/a"])
        expect(yield* service.list()).toHaveLength(1)
        yield* service.reply({ requestID: request.id, reply: "once" })
        yield* Fiber.join(fiber)
      }),
    )

    it.effect(`refuses machine-specific ${action} rules`, () =>
      Effect.gen(function* () {
        yield* setup([
          ...Agent.Info.default(Agent.ID.make("test")).permissions,
          { action, resource: "gpu:*", effect: "deny" },
        ])
        const service = yield* Permission.Service
        expect(
          yield* service.assert(assertion({ action, resources: ["gpu:/work/a"] })).pipe(Effect.flip),
        ).toBeInstanceOf(Permission.BlockedError)
        expect(yield* service.list()).toEqual([])
      }),
    )
  }

  it.effect("applies default environment-file exceptions equally to local and machine paths", () =>
    Effect.gen(function* () {
      yield* setup(Agent.Info.default(Agent.ID.make("test")).permissions)
      const service = yield* Permission.Service
      for (const prefix of ["", "gpu:/work/"]) {
        expect(yield* service.ask(assertion({ resources: [`${prefix}.env.production`] }))).toMatchObject({
          effect: "ask",
        })
        yield* service.reply({ requestID: Permission.ID.create("per_test"), reply: "once" })
        expect(yield* service.ask(assertion({ resources: [`${prefix}.env.example`] }))).toMatchObject({
          effect: "allow",
        })
      }
      expect(yield* service.list()).toEqual([])
    }),
  )

  for (const [action, resource] of [
    ["edit", "gpu:/work/a"],
    ["shell", "pwd"],
  ])
    it.effect(`preserves global ${action} asks and denies`, () =>
      Effect.gen(function* () {
        yield* setup([
          ...Agent.Info.default(Agent.ID.make("test")).permissions,
          { action, resource: "*", effect: "ask" },
        ])
        const { service, fiber, request } = yield* waitForRequest({ action, resources: [resource] })
        expect(request.action).toBe(action)
        yield* service.reply({ requestID: request.id, reply: "once" })
        yield* Fiber.join(fiber)
        yield* setRules([{ action, resource: "*", effect: "deny" }])
        expect(yield* service.assert(assertion({ action, resources: [resource] })).pipe(Effect.flip)).toBeInstanceOf(
          Permission.BlockedError,
        )
      }),
    )

  it.effect("applies saved broad approvals to machine paths with normal configured deny precedence", () =>
    Effect.gen(function* () {
      yield* setup([{ action: "read", resource: "gpu:*", effect: "ask" }])
      const saved = yield* PermissionSaved.Service
      yield* saved.add({ projectID: Project.ID.global, action: "read", resources: ["*"] })
      const service = yield* Permission.Service
      expect(yield* service.ask(assertion({ resources: ["gpu:/work/a"] }))).toMatchObject({ effect: "allow" })
      yield* setRules([{ action: "read", resource: "gpu:*", effect: "deny" }])
      expect(yield* service.ask(assertion({ resources: ["gpu:/work/a"] }))).toMatchObject({ effect: "deny" })
      expect(yield* service.list()).toEqual([])
    }),
  )

  it.effect("allows managed output reads without granting external directory access", () =>
    Effect.gen(function* () {
      yield* setup([
        { action: "*", resource: "*", effect: "deny" },
        { action: "read", resource: "*", effect: "allow" },
      ])
      const service = yield* Permission.Service

      expect(yield* service.ask(assertion({ resources: ["tool_123"] }))).toMatchObject({ effect: "allow" })
      expect(
        yield* service.ask(assertion({ action: "external_directory", resources: ["/tmp/tool-output/*"] })),
      ).toMatchObject({ effect: "deny" })
    }),
  )

  it.effect("uses build permissions when the Session agent is omitted", () =>
    Effect.gen(function* () {
      yield* setup()
      const { db } = yield* Database.Service
      yield* db
        .update(SessionTable)
        .set({ agent: null })
        .where(eq(SessionTable.id, Session.ID.make("ses_test")))
        .run()
        .pipe(Effect.orDie)
      const agents = yield* Agent.Service
      yield* agents.transform((editor) =>
        editor.update(Agent.ID.make("build"), (agent) => {
          agent.permissions = [{ action: "custom", resource: "*", effect: "allow" }]
        }),
      )

      const service = yield* Permission.Service
      expect(yield* service.ask(assertion({ action: "custom", resources: ["*"] }))).toEqual({
        id: Permission.ID.create("per_test"),
        effect: "allow",
      })
      expect(yield* service.list()).toEqual([])
    }),
  )

  it.effect("denies omitted-agent permissions when no primary default agent exists", () =>
    Effect.gen(function* () {
      yield* setup()
      const { db } = yield* Database.Service
      yield* db
        .update(SessionTable)
        .set({ agent: null })
        .where(eq(SessionTable.id, Session.ID.make("ses_test")))
        .run()
        .pipe(Effect.orDie)
      const agents = yield* Agent.Service
      yield* agents.transform((editor) => {
        editor.remove(Agent.ID.make("test"))
        editor.remove(Agent.ID.make("build"))
      })

      const service = yield* Permission.Service
      expect(yield* service.ask(assertion())).toEqual({ id: Permission.ID.create("per_test"), effect: "deny" })
      expect(yield* service.list()).toEqual([])
    }),
  )

  it.effect("evaluates bash with the normal configured-rule semantics", () =>
    Effect.gen(function* () {
      yield* setup([{ action: "*", resource: "*", effect: "allow" }])
      const service = yield* Permission.Service
      const bash = assertion({ action: "bash", resources: ["pwd"] })
      expect(yield* service.ask(bash)).toEqual({ id: Permission.ID.create("per_test"), effect: "allow" })

      yield* setRules([])
      expect(yield* service.ask(bash)).toEqual({ id: Permission.ID.create("per_test"), effect: "ask" })
      expect(yield* service.get(Permission.ID.create("per_test"))).toBeDefined()
    }),
  )

  it.effect("merges session rules after agent rules and before saved approvals", () =>
    Effect.gen(function* () {
      yield* setup([{ action: "*", resource: "*", effect: "allow" }])
      const { db } = yield* Database.Service
      const service = yield* Permission.Service
      const setSession = (permission: Permission.Ruleset) =>
        db
          .update(SessionTable)
          .set({ permission })
          .where(eq(SessionTable.id, Session.ID.make("ses_test")))
          .run()
          .pipe(Effect.orDie)

      yield* setSession([{ action: "edit", resource: "/original/**", effect: "deny" }])
      expect(yield* service.ask(assertion({ action: "edit", resources: ["/original/src/index.ts"] }))).toMatchObject({
        effect: "deny",
      })

      yield* setRules([])
      const saved = yield* PermissionSaved.Service
      yield* saved.add({ projectID: Project.ID.global, action: "bash", resources: ["pwd"] })
      yield* setSession([{ action: "bash", resource: "*", effect: "deny" }])
      expect(yield* service.ask(assertion({ action: "bash", resources: ["pwd"] }))).toMatchObject({ effect: "deny" })
      yield* setSession([{ action: "bash", resource: "*", effect: "ask" }])
      expect(yield* service.ask(assertion({ action: "bash", resources: ["pwd"] }))).toMatchObject({ effect: "allow" })
    }),
  )

  it.effect("uses saved bash approvals while preserving configured deny precedence", () =>
    Effect.gen(function* () {
      yield* setup()
      const saved = yield* PermissionSaved.Service
      yield* saved.add({ projectID: Project.ID.global, action: "bash", resources: ["pwd"] })

      const service = yield* Permission.Service
      expect(yield* service.ask(assertion({ action: "bash", resources: ["pwd"] }))).toEqual({
        id: Permission.ID.create("per_test"),
        effect: "allow",
      })
      expect(yield* service.list()).toEqual([])

      yield* setRules([{ action: "bash", resource: "*", effect: "deny" }])
      expect(yield* service.ask(assertion({ action: "bash", resources: ["pwd"] }))).toEqual({
        id: Permission.ID.create("per_test"),
        effect: "deny",
      })
    }),
  )

  it.effect("resolves an asked permission once", () =>
    Effect.gen(function* () {
      yield* setup()
      const { service, fiber, request } = yield* waitForRequest()
      expect(yield* service.list()).toEqual([request])
      expect(yield* service.forSession(request.sessionID)).toEqual([request])
      expect(yield* service.forSession(Session.ID.make("ses_other"))).toEqual([])
      expect(yield* service.get(request.id)).toEqual(request)
      yield* service.reply({ requestID: request.id, reply: "once" })
      yield* Fiber.join(fiber)
      expect(yield* service.list()).toEqual([])
      expect(yield* service.get(request.id)).toBeUndefined()
    }),
  )

  it.effect("accepts a session reply for a waiting request without saving a project approval", () =>
    Effect.gen(function* () {
      yield* setup()
      const bus = yield* Bus.Service
      const replied = yield* Deferred.make<Permission.Reply>()
      const unsubscribe = yield* bus.listen((event) => {
        if (event.type !== Permission.Event.Replied.type) return Effect.void
        const data = event.data as { reply: Permission.Reply }
        return Deferred.succeed(replied, data.reply).pipe(Effect.asVoid)
      })
      yield* Effect.addFinalizer(() => unsubscribe)
      const { service, fiber, request } = yield* waitForRequest({ save: ["src/*"] })
      yield* service.reply({ requestID: request.id, reply: "session" })
      expect(yield* Deferred.await(replied)).toBe("session")
      yield* Fiber.join(fiber)
      expect(yield* service.list()).toEqual([])
      expect(yield* PermissionSaved.Service.use((saved) => saved.list())).toEqual([])
    }),
  )

  it.effect("saves a session reply's save patterns only for that session", () =>
    Effect.gen(function* () {
      yield* setup()
      yield* approveForSession()
      const { db } = yield* Database.Service
      expect(yield* PermissionSaved.Service.use((saved) => saved.list())).toEqual([])
      expect(
        yield* db
          .select()
          .from(SessionPermissionTable)
          .where(eq(SessionPermissionTable.session_id, Session.ID.make("ses_test")))
          .all()
          .pipe(Effect.orDie),
      ).toMatchObject([{ session_id: "ses_test", action: "read", resource: "src/*" }])

      const service = yield* Permission.Service
      expect(
        yield* service.ask(assertion({ id: Permission.ID.create("per_session_next"), resources: ["src/next.ts"] })),
      ).toMatchObject({ effect: "allow" })
      const outside = yield* service.ask(
        assertion({ id: Permission.ID.create("per_session_outside"), resources: ["docs/readme.md"] }),
      )
      expect(outside.effect).toBe("ask")
      yield* service.reply({ requestID: outside.id, reply: "once" })

      const otherID = Session.ID.make("ses_other")
      yield* setup([], otherID)
      const other = yield* service.ask(
        assertion({ id: Permission.ID.create("per_session_other"), sessionID: otherID, resources: ["src/next.ts"] }),
      )
      expect(other.effect).toBe("ask")
      yield* service.reply({ requestID: other.id, reply: "once" })
    }),
  )

  it.effect("settles matching pending requests in the same session after a session reply", () =>
    Effect.gen(function* () {
      yield* setup()
      yield* setup([], Session.ID.make("ses_other"))
      const first = yield* waitForRequest({ id: Permission.ID.create("per_first"), save: ["src/*"] })
      const sibling = yield* waitForRequest({
        id: Permission.ID.create("per_sibling"),
        resources: ["src/sibling.ts"],
      })
      const other = yield* waitForRequest({
        id: Permission.ID.create("per_other"),
        sessionID: Session.ID.make("ses_other"),
        resources: ["src/other.ts"],
      })
      yield* first.service.reply({ requestID: first.request.id, reply: "session" })
      yield* Fiber.join(first.fiber)
      yield* Fiber.join(sibling.fiber)
      expect(yield* first.service.list()).toEqual([other.request])
      yield* Fiber.interrupt(other.fiber)
      expect(yield* first.service.list()).toEqual([])
    }),
  )

  it.effect("does not inherit session approvals into forks or child sessions", () =>
    Effect.gen(function* () {
      yield* setup()
      yield* approveForSession()
      const childID = Session.ID.make("ses_child")
      const forkID = Session.ID.make("ses_fork")
      yield* setup([], childID)
      yield* setup([], forkID)
      const { db } = yield* Database.Service
      yield* db
        .update(SessionTable)
        .set({ parent_id: Session.ID.make("ses_test") })
        .where(eq(SessionTable.id, childID))
        .run()
        .pipe(Effect.orDie)
      yield* db
        .update(SessionTable)
        .set({ fork_session_id: Session.ID.make("ses_test") })
        .where(eq(SessionTable.id, forkID))
        .run()
        .pipe(Effect.orDie)

      const service = yield* Permission.Service
      for (const sessionID of [childID, forkID]) {
        const id = Permission.ID.create(`per_${sessionID}`)
        expect(yield* service.ask(assertion({ id, sessionID, resources: ["src/index.ts"] }))).toMatchObject({
          effect: "ask",
        })
        yield* service.reply({ requestID: id, reply: "once" })
      }
      expect(
        yield* service.ask(assertion({ id: Permission.ID.create("per_own"), resources: ["src/index.ts"] })),
      ).toMatchObject({
        effect: "allow",
      })
      expect(yield* db.select().from(SessionPermissionTable).all().pipe(Effect.orDie)).toEqual([
        { session_id: Session.ID.make("ses_test"), action: "read", resource: "src/*" },
      ])
    }),
  )

  it.effect("clears session approvals when the session is deleted", () =>
    Effect.gen(function* () {
      yield* setup()
      yield* approveForSession()
      const { db } = yield* Database.Service
      const rows = () => db.select().from(SessionPermissionTable).all().pipe(Effect.orDie)
      expect(yield* rows()).toHaveLength(1)
      yield* db
        .delete(SessionTable)
        .where(eq(SessionTable.id, Session.ID.make("ses_test")))
        .run()
        .pipe(Effect.orDie)
      expect(yield* rows()).toEqual([])
    }),
  )

  it.effect("keeps no session approval when a request has no save patterns", () =>
    Effect.gen(function* () {
      yield* setup()
      const service = yield* Permission.Service
      for (const [index, save] of [undefined, [] as readonly string[]].entries()) {
        const id = Permission.ID.create(`per_nosave_${index}`)
        const { fiber, request } = yield* waitForRequest(save === undefined ? { id } : { id, save })
        expect(request.save ?? undefined).toEqual(save)
        yield* service.reply({ requestID: request.id, reply: "session" })
        yield* Fiber.join(fiber)
      }
      const { db } = yield* Database.Service
      expect(yield* db.select().from(SessionPermissionTable).all().pipe(Effect.orDie)).toEqual([])
      const next = yield* service.ask(assertion({ id: Permission.ID.create("per_after_nosave"), save: ["src/*"] }))
      expect(next.effect).toBe("ask")
      yield* service.reply({ requestID: next.id, reply: "once" })
    }),
  )

  test("restores session approvals after the service and storage are rebuilt", async () => {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const dir = yield* tmpdirScoped()
          const file = path.join(dir.path, "permission.sqlite")
          const build = () => {
            const config = Config.testLayer()
            return Layer.merge(
              AppNodeBuilder.build(
                LayerNode.group([
                  Database.node,
                  Bus.node,
                  SessionStore.node,
                  PermissionSaved.node,
                  Agent.node,
                  PluginHooks.node,
                  Permission.node,
                ]),
                [
                  Location.node.replace(current),
                  Config.node.replace(config),
                  Database.node.replace(Database.configured({ path: file })),
                ],
              ),
              config,
            )
          }
          yield* Effect.gen(function* () {
            yield* setup()
            yield* approveForSession()
            expect(
              yield* Permission.Service.use((service) =>
                service.ask(assertion({ id: Permission.ID.create("per_before_restart"), resources: ["src/first.ts"] })),
              ),
            ).toMatchObject({ effect: "allow" })
          }).pipe(Effect.provide(build()))
          yield* Effect.gen(function* () {
            yield* setup()
            expect(yield* PermissionSaved.Service.use((saved) => saved.list())).toEqual([])
            expect(
              yield* Permission.Service.use((service) =>
                service.ask(assertion({ id: Permission.ID.create("per_after_restart"), resources: ["src/next.ts"] })),
              ),
            ).toMatchObject({ effect: "allow" })
          }).pipe(Effect.provide(build()))
        }),
      ),
    )
  })

  it.live("keeps configured and managed denies ahead of session approvals", () =>
    Effect.gen(function* () {
      yield* setup()
      yield* approveForSession()
      const service = yield* Permission.Service
      yield* setRules([{ action: "read", resource: "src/secret.ts", effect: "deny" }])
      expect(
        yield* service.ask(assertion({ id: Permission.ID.create("per_allow_narrow"), resources: ["src/index.ts"] })),
      ).toMatchObject({ effect: "allow" })
      expect(
        yield* service.ask(assertion({ id: Permission.ID.create("per_deny_narrow"), resources: ["src/secret.ts"] })),
      ).toMatchObject({ effect: "deny" })
      yield* setPolicies({ action: "tool.use", resource: "read:src/managed.ts", effect: "deny" })
      expect(
        yield* service.ask(assertion({ id: Permission.ID.create("per_deny_managed"), resources: ["src/managed.ts"] })),
      ).toMatchObject({ effect: "deny" })
      yield* setRules([{ action: "read", resource: "*", effect: "deny" }])
      expect(
        yield* service.ask(assertion({ id: Permission.ID.create("per_deny_all"), resources: ["src/index.ts"] })),
      ).toMatchObject({ effect: "deny" })
    }),
  )

  it.live("requires a fresh decision for requests managed policy marks required", () =>
    Effect.gen(function* () {
      yield* setup()
      yield* approveForSession({ action: "shell", resources: ["git push origin main"], save: ["git push *"] })
      const service = yield* Permission.Service
      expect(
        yield* service.ask(
          assertion({
            id: Permission.ID.create("per_shell_allowed"),
            action: "shell",
            resources: ["git push origin main"],
          }),
        ),
      ).toMatchObject({ effect: "allow" })
      yield* setPolicies({ action: "experimental.tool.auto", resource: "shell:git push *", effect: "deny" })
      const id = Permission.ID.create("per_shell_required")
      const asked = yield* service.ask(
        assertion({
          id,
          action: "shell",
          resources: ["git push origin main"],
          save: ["git push *"],
        }),
      )
      expect(asked.effect).toBe("ask")
      const pending = yield* service.get(id)
      expect(pending?.metadata?.required).toBe(true)
      expect(pending?.save).toBeUndefined()
      yield* service.reply({ requestID: asked.id, reply: "once" })
    }),
  )

  it.live("ignores session approvals when managed policy denies saving", () =>
    Effect.gen(function* () {
      yield* setup()
      yield* approveForSession({ action: "shell", resources: ["ls -la"], save: ["ls *"] })
      const service = yield* Permission.Service
      expect(
        yield* service.ask(
          assertion({ id: Permission.ID.create("per_shell_saved"), action: "shell", resources: ["ls -la"] }),
        ),
      ).toMatchObject({ effect: "allow" })
      yield* setPolicies({ action: "experimental.permission.save", resource: "*", effect: "deny" })
      const id = Permission.ID.create("per_shell_save_denied")
      const asked = yield* service.ask(assertion({ id, action: "shell", resources: ["ls -la"], save: ["ls *"] }))
      expect(asked.effect).toBe("ask")
      const pending = yield* service.get(id)
      expect(pending?.save).toBeUndefined()
      expect(pending?.metadata?.required).toBeUndefined()
      yield* service.reply({ requestID: asked.id, reply: "once" })
      const plain = yield* service.ask(
        assertion({ id: Permission.ID.create("per_shell_save_denied_plain"), action: "shell", resources: ["ls -la"] }),
      )
      expect(plain.effect).toBe("ask")
      yield* service.reply({ requestID: plain.id, reply: "once" })
      const { db } = yield* Database.Service
      expect(yield* db.select().from(SessionPermissionTable).all().pipe(Effect.orDie)).toHaveLength(1)
    }),
  )

  it.effect("shows a nested call's request on its parent's row until the scope closes", () =>
    Effect.gen(function* () {
      yield* setup()
      const service = yield* Permission.Service
      const source = { type: "tool" as const, messageID: "msg_test", id: "call_child" }
      const ask = (id: string) => service.ask(assertion({ id: Permission.ID.create(id), source }))
      yield* service
        .nested(Tool.CallID.make("call_child"), Tool.CallID.make("call_parent"))
        .pipe(Effect.andThen(ask("per_nested")), Effect.scoped)
      yield* ask("per_after")
      expect((yield* service.get(Permission.ID.create("per_nested")))?.source).toEqual({ ...source, id: "call_parent" })
      expect((yield* service.get(Permission.ID.create("per_after")))?.source).toEqual(source)
    }),
  )

  it.effect("shows a call nested two deep on the outermost call's row", () =>
    Effect.gen(function* () {
      yield* setup()
      const service = yield* Permission.Service
      const source = { type: "tool" as const, messageID: "msg_test", id: "call_grandchild" }
      yield* service
        .nested(Tool.CallID.make("call_child"), Tool.CallID.make("call_parent"))
        .pipe(
          Effect.andThen(service.nested(Tool.CallID.make("call_grandchild"), Tool.CallID.make("call_child"))),
          Effect.andThen(service.ask(assertion({ id: Permission.ID.create("per_deep"), source }))),
          Effect.scoped,
        )
      expect((yield* service.get(Permission.ID.create("per_deep")))?.source).toEqual({ ...source, id: "call_parent" })
    }),
  )

  it.effect("drops undefined metadata values so pending requests encode as JSON", () =>
    Effect.gen(function* () {
      yield* setup()
      // Tools copy optional model inputs straight into metadata, so omitted inputs arrive as undefined values.
      const { service, request } = yield* waitForRequest({
        action: "glob",
        resources: ["/project"],
        metadata: {
          root: "/project",
          path: undefined,
          hidden: undefined,
          limit: undefined,
          trigger: { type: "at", at: "2026-11-25T12:00:00.000Z", tz: undefined },
        },
      })
      expect(request.metadata).toStrictEqual({
        root: "/project",
        trigger: { type: "at", at: "2026-11-25T12:00:00.000Z" },
      })
      expect(yield* service.forSession(request.sessionID)).toEqual([request])
      // HttpApi encodes JSON success bodies through Schema.toCodecJson, which rejects undefined values in Unknown.
      const encode = Schema.encodeEffect(Schema.toCodecJson(Schema.Struct({ data: Schema.Array(Permission.Request) })))
      expect(yield* encode({ data: yield* service.forSession(request.sessionID) })).toEqual({
        data: [
          {
            id: request.id,
            sessionID: request.sessionID,
            action: "glob",
            resources: ["/project"],
            metadata: {
              root: "/project",
              trigger: { type: "at", at: "2026-11-25T12:00:00.000Z" },
            },
          },
        ],
      })
    }),
  )

  it.effect("defects when an asked permission is declined", () =>
    Effect.gen(function* () {
      yield* setup()
      const { service, fiber, request } = yield* waitForRequest()
      yield* service.reply({ requestID: request.id, reply: "reject" })
      const exit = yield* Fiber.await(fiber)

      expect(exit._tag).toBe("Failure")
      if (exit._tag === "Failure")
        expect(
          exit.cause.reasons.some(
            (reason) => Cause.isDieReason(reason) && reason.defect instanceof Permission.DeclinedError,
          ),
        ).toBe(true)
      expect(yield* service.list()).toEqual([])
    }),
  )

  it.effect("rejects sibling requests in the same step and leaves another step's request pending", () =>
    Effect.gen(function* () {
      yield* setup()
      const service = yield* Permission.Service
      const ask = (call: string, messageID: string) =>
        service.ask(
          assertion({
            id: Permission.ID.create(`per_${call}`),
            source: { type: "tool", messageID, id: `call_${call}` },
          }),
        )
      const first = yield* ask("first", "msg_one")
      yield* ask("sibling", "msg_one")
      const other = yield* ask("other", "msg_two")
      yield* service.reply({ requestID: first.id, reply: "reject" })
      expect((yield* service.list()).map((request) => request.id)).toEqual([other.id])
    }),
  )

  it.effect("stores and removes saved resources for a project", () =>
    Effect.gen(function* () {
      yield* setup()
      const service = yield* Permission.Service
      const asked = yield* Deferred.make<Permission.Request>()
      const bus = yield* Bus.Service
      const unsubscribe = yield* bus.listen((event) =>
        event.type === Permission.Event.Asked.type
          ? Deferred.succeed(asked, event.data as Permission.Request).pipe(Effect.asVoid)
          : Effect.void,
      )
      yield* Effect.addFinalizer(() => unsubscribe)
      const fiber = yield* service.assert(assertion({ save: ["src/*"] })).pipe(Effect.forkScoped)
      const request = yield* Deferred.await(asked)
      yield* service.reply({ requestID: request.id, reply: "always" })
      yield* Fiber.join(fiber)

      const { db } = yield* Database.Service
      expect(
        yield* db.select().from(PermissionTable).where(eq(PermissionTable.project_id, Project.ID.global)).all(),
      ).toMatchObject([{ action: "read", resource: "src/*" }])
      expect(yield* db.select().from(SessionPermissionTable).all().pipe(Effect.orDie)).toEqual([])
      const saved = yield* PermissionSaved.Service
      const id = (yield* saved.list())[0]!.id
      expect(yield* saved.list()).toMatchObject([
        { id, projectID: Project.ID.global, action: "read", resource: "src/*" },
      ])
      yield* service.assert(assertion({ id: Permission.ID.create("per_next"), resources: ["src/next.ts"] }))
      yield* saved.remove(id)
      expect(yield* saved.list()).toEqual([])
    }),
  )

  it.effect("edits saved approvals and enforces the edited rule", () =>
    Effect.gen(function* () {
      yield* setup()
      const saved = yield* PermissionSaved.Service
      const service = yield* Permission.Service
      yield* saved.add({ projectID: Project.ID.global, action: "read", resources: ["src/*", "docs/*"] })
      const src = (yield* saved.list()).find((item) => item.resource === "src/*")

      expect(yield* saved.update({ id: src!.id, resource: "src/allowed.ts" })).toMatchObject({
        id: src!.id,
        projectID: Project.ID.global,
        action: "read",
        resource: "src/allowed.ts",
      })
      expect(
        yield* service.ask(assertion({ id: Permission.ID.create("per_allowed"), resources: ["src/allowed.ts"] })),
      ).toMatchObject({ effect: "allow" })
      expect(
        yield* service.ask(assertion({ id: Permission.ID.create("per_other"), resources: ["src/other.ts"] })),
      ).toMatchObject({ effect: "ask" })

      expect(yield* saved.update({ id: src!.id, resource: "docs/*" }).pipe(Effect.flip)).toMatchObject({
        _tag: "PermissionSaved.ConflictError",
        id: src!.id,
        resource: "docs/*",
      })
      expect(
        yield* saved.update({ id: PermissionSaved.ID.make("psv_missing"), action: "edit" }).pipe(Effect.flip),
      ).toMatchObject({ _tag: "PermissionSaved.NotFoundError" })
    }),
  )

  for (const guard of ["configured deny", "missing Session"] as const) {
    it.effect(`skips pending auto-approval after always for ${guard}`, () =>
      Effect.gen(function* () {
        yield* setup()
        yield* setup([], Session.ID.make("ses_other"))
        const agents = yield* Agent.Service
        yield* agents.transform((editor) =>
          editor.update(Agent.ID.make("reviewer"), (agent) => {
            agent.permissions = []
          }),
        )
        const selected = yield* waitForRequest({ save: ["src/*"] })
        const other = yield* waitForRequest({
          id: Permission.ID.create("per_other"),
          sessionID: Session.ID.make("ses_other"),
          agent: Agent.ID.make("reviewer"),
        })
        if (guard === "configured deny") {
          yield* agents.transform((editor) =>
            editor.update(Agent.ID.make("reviewer"), (agent) => {
              agent.permissions = [{ action: "read", resource: "*", effect: "deny" }]
            }),
          )
        }
        if (guard === "missing Session") {
          const { db } = yield* Database.Service
          yield* db.delete(SessionTable).where(eq(SessionTable.id, other.request.sessionID)).run().pipe(Effect.orDie)
        }
        yield* selected.service.reply({ requestID: selected.request.id, reply: "always" })
        yield* Fiber.join(selected.fiber)
        expect(yield* selected.service.list()).toEqual([other.request])
        expect(other.fiber.pollUnsafe()).toBeUndefined()
        yield* Fiber.interrupt(other.fiber)
        expect(yield* selected.service.list()).toEqual([])
      }),
    )
  }
})

describe("shell scanner permission impact", () => {
  // Fixed cases require matching outcomes; remaining differences are investigation snapshots, not contracts.
  // These service-level cases all have command resources; tool tests cover skipped checks and directories.
  // Outcome pairs are [legacy, native].
  for (const fixture of [
    {
      name: "timed command preserves wrapper approvals",
      shell: "bash",
      command: "time -p git status",
      approved: ["time *"],
      exact: ["time -p git status"],
      denied: "time -p git status",
      savedEffect: ["allow", "allow"],
      exactEffect: ["allow", "allow"],
      deniedEffect: ["deny", "deny"],
    },
    {
      name: "coprocess command preserves wrapper approvals",
      shell: "bash",
      command: "coproc git status",
      approved: ["coproc *"],
      exact: ["coproc git status"],
      denied: "coproc git status",
      savedEffect: ["allow", "allow"],
      exactEffect: ["allow", "allow"],
      deniedEffect: ["deny", "deny"],
    },
    {
      name: "declarations and unset",
      shell: "bash",
      command: "export X=value; unset X; git status",
      approved: ["git status *"],
      exact: ["git status"],
      denied: "export *",
      savedEffect: ["allow", "allow"],
      exactEffect: ["allow", "allow"],
      deniedEffect: ["allow", "allow"],
    },
    {
      name: "export with an approved command substitution",
      shell: "bash",
      command: "export VERSION=$(git describe --tags); npm run build",
      approved: ["git describe *", "npm run build *"],
      exact: ["git describe --tags", "npm run build"],
      denied: "export *",
      savedEffect: ["allow", "allow"],
      exactEffect: ["allow", "allow"],
      deniedEffect: ["allow", "allow"],
    },
    {
      name: "export retains checks on the command substitution",
      shell: "bash",
      command: "export VERSION=$(git describe --tags); npm run build",
      approved: ["git describe *", "npm run build *"],
      exact: ["git describe --tags", "npm run build"],
      denied: "git describe *",
      savedEffect: ["allow", "allow"],
      exactEffect: ["allow", "allow"],
      deniedEffect: ["deny", "deny"],
    },
    {
      name: "redirect after a conditional list",
      shell: "bash",
      command: "printf ok && git status > output",
      approved: ["printf *", "git status *"],
      exact: ["printf ok", "git status"],
      denied: "git status *",
      savedEffect: ["allow", "allow"],
      exactEffect: ["allow", "ask"],
      deniedEffect: ["deny", "deny"],
    },
    {
      name: "redirect after a pipeline",
      shell: "bash",
      command: "printf ok | cat < input > output",
      approved: ["printf *", "cat *"],
      exact: ["printf ok", "cat"],
      denied: "cat *",
      savedEffect: ["allow", "allow"],
      exactEffect: ["allow", "ask"],
      deniedEffect: ["deny", "deny"],
    },
    {
      name: "assignment redirect followed by a command",
      shell: "bash",
      command: "FOO=bar > output; printf done",
      approved: ["printf *"],
      exact: ["printf done"],
      denied: "FOO=bar > output",
      savedEffect: ["ask", "ask"],
      exactEffect: ["ask", "ask"],
      deniedEffect: ["deny", "deny"],
    },
    {
      name: "assignment redirect with an approved command substitution",
      shell: "bash",
      command: "VERSION=$(git describe --tags) > build/version.txt",
      approved: ["git describe *"],
      exact: ["git describe --tags"],
      denied: "VERSION=$(git describe --tags) > build/version.txt",
      savedEffect: ["ask", "ask"],
      exactEffect: ["ask", "ask"],
      deniedEffect: ["deny", "deny"],
    },
    {
      name: "substitution in a saved prefix",
      shell: "bash",
      command: "git $(printf diff) --stat",
      approved: ["git *", "printf *"],
      exact: ["git $(printf diff) --stat", "printf diff"],
      denied: "git $(printf diff) --stat",
      savedEffect: ["allow", "allow"],
      exactEffect: ["allow", "allow"],
      deniedEffect: ["deny", "deny"],
    },
    {
      name: "standalone PowerShell scriptblock caller",
      shell: "pwsh",
      command: "ForEach-Object { Write-Output value }",
      approved: ["Write-Output *"],
      exact: ["Write-Output value"],
      denied: "ForEach-Object *",
      savedEffect: ["allow", "allow"],
      exactEffect: ["allow", "allow"],
      deniedEffect: ["allow", "allow"],
    },
    {
      name: "tab-separated PowerShell command",
      shell: "pwsh",
      command: "git\tstatus; Write-Output done",
      approved: ["git status *", "Write-Output *"],
      exact: ["git status", "Write-Output done"],
      denied: "git\tstatus",
      savedEffect: ["allow", "ask"],
      exactEffect: ["allow", "ask"],
      deniedEffect: ["allow", "deny"],
    },
    {
      name: "PowerShell equals-joined argument",
      shell: "pwsh",
      command: "git --work-tree=src status",
      approved: ["git --work-tree *"],
      exact: ["git --work-tree"],
      denied: "git --work-tree",
      savedEffect: ["allow", "ask"],
      exactEffect: ["allow", "ask"],
      deniedEffect: ["deny", "allow"],
    },
    {
      name: "trailing redirect after list operator",
      shell: "bash",
      command: "true && cat > secret",
      approved: ["true *", "cat *"],
      exact: ["true", "cat"],
      denied: "* > secret*",
      savedEffect: ["allow", "allow"],
      exactEffect: ["allow", "ask"],
      deniedEffect: ["allow", "deny"],
    },
    {
      name: "commandless redirect write",
      shell: "zsh",
      command: ">> ~/.zshrc <<< 'x'",
      approved: [">> *"],
      exact: [">> ~/.zshrc <<< 'x'"],
      denied: ">> *",
      savedEffect: ["allow", "allow"],
      exactEffect: ["allow", "allow"],
      deniedEffect: ["deny", "deny"],
    },
    {
      name: "PowerShell .NET method invocation",
      shell: "pwsh",
      command: '[IO.File]::Delete("C:\\victim")',
      approved: ["[IO.File]::Delete(*"],
      exact: ['[IO.File]::Delete("C:\\victim")'],
      denied: "*Delete(*",
      savedEffect: ["allow", "allow"],
      exactEffect: ["allow", "allow"],
      deniedEffect: ["deny", "deny"],
    },
  ] as const) {
    for (const scenario of [
      { name: "no approval", saved: [], rules: [], expected: ["ask", "ask"] },
      { name: "saved wildcard", saved: ["*"], rules: [], expected: ["allow", "allow"] },
      { name: "saved command approvals", saved: fixture.approved, rules: [], expected: fixture.savedEffect },
      {
        name: "exact configured approvals",
        saved: [],
        rules: fixture.exact.map((resource): Permission.Rule => ({ action: "shell", resource, effect: "allow" })),
        expected: fixture.exactEffect,
      },
      {
        name: "exact saved approvals",
        saved: fixture.exact,
        rules: [],
        expected: fixture.exactEffect,
      },
      {
        name: "configured deny despite saved wildcard",
        saved: ["*"],
        rules: [{ action: "shell", resource: fixture.denied, effect: "deny" }] satisfies Permission.Ruleset,
        expected: fixture.deniedEffect,
      },
    ] as const) {
      it.live(`${fixture.name}: ${scenario.name}`, () =>
        Effect.gen(function* () {
          yield* setup(scenario.rules)
          const saved = yield* PermissionSaved.Service
          yield* saved.add({ projectID: Project.ID.global, action: "shell", resources: scenario.saved })
          const service = yield* Permission.Service

          const parsed = yield* ShellParse.scan(fixture.command, fixture.shell, "/project")
          expect(parsed.commands.length).toBeGreaterThan(0)
          expect(parsed.directories).toEqual([])
          const result = yield* service.ask(
            assertion({
              action: "shell",
              resources: parsed.commands.map((command) => command.resource),
              save: parsed.commands.map((command) => command.save),
            }),
          )
          expect(result.effect).toBe(scenario.expected[1])
          const pending = yield* service.list()
          expect(pending).toHaveLength(result.effect === "ask" ? 1 : 0)
          if (result.effect === "ask") {
            expect(pending[0]?.resources).toEqual(parsed.commands.map((command) => command.resource))
            expect(pending[0]?.save).toEqual(parsed.commands.map((command) => command.save))
            yield* service.reply({ requestID: result.id, reply: "once" })
            expect(yield* service.list()).toEqual([])
          }
        }),
      )
    }
  }

  // Grant/repeat rows select the granting parser; repeat columns select the parser used afterwards.
  for (const fixture of [
    {
      name: "numeric npm script prefix",
      shell: "bash",
      command: "npm run 123",
      grants: [["npm run *"], ["npm run 123 *"]],
      repeat: [
        ["allow", "allow"],
        ["allow", "allow"],
      ],
      next: "npm run build",
      nextEffect: ["allow", "ask"],
    },
    {
      name: "numeric AWS option prefix",
      shell: "bash",
      command: "aws --cli-read-timeout 60 s3 ls",
      grants: [["aws --cli-read-timeout s3 *"], ["aws --cli-read-timeout 60 *"]],
      repeat: [
        ["ask", "ask"],
        ["allow", "allow"],
      ],
      next: "aws --cli-read-timeout 60 ec2 describe-instances",
      nextEffect: ["ask", "allow"],
    },
    {
      name: "substitution prefix",
      shell: "bash",
      command: "git $(printf diff) --stat",
      grants: [
        ["git --stat *", "printf *"],
        ["git $(printf diff) *", "printf *"],
      ],
      repeat: [
        ["ask", "ask"],
        ["allow", "allow"],
      ],
      next: "git --stat",
      nextEffect: ["allow", "ask"],
    },
    {
      name: "redirect prefix",
      shell: "bash",
      command: "printf ok && git status > output",
      grants: [
        ["printf *", "git status *"],
        ["printf *", "git status *"],
      ],
      repeat: [
        ["allow", "allow"],
        ["allow", "allow"],
      ],
      next: "git status --short",
      nextEffect: ["allow", "allow"],
    },
    {
      name: "assignment redirect prefix",
      shell: "bash",
      command: "FOO=bar > output; printf done",
      grants: [["printf *"], ["FOO=bar > *", "printf *"]],
      repeat: [
        ["ask", "allow"],
        ["ask", "allow"],
      ],
      next: "FOO=bar rm -rf /",
      nextEffect: ["ask", "ask"],
    },
    {
      name: "PowerShell method prefix",
      shell: "pwsh",
      command: '[IO.File]::Delete("C:\\first")',
      grants: [["[IO.File]::Delete(*"], ["[IO.File]::Delete(*"]],
      repeat: [
        ["allow", "allow"],
        ["allow", "allow"],
      ],
      next: '[IO.File]::WriteAllText("C:\\first", "x")',
      nextEffect: ["ask", "ask"],
    },
    {
      name: "PowerShell tab prefix",
      shell: "pwsh",
      command: "git\tstatus; Write-Output done",
      grants: [["Write-Output *"], ["git\tstatus *", "Write-Output *"]],
      repeat: [
        ["allow", "ask"],
        ["allow", "allow"],
      ],
      next: "git status",
      nextEffect: ["ask", "ask"],
    },
  ] as const) {
    it.live(`${fixture.name}: always allow covers repeat execution and narrows prefix scope`, () =>
      Effect.gen(function* () {
        yield* setup()
        const service = yield* Permission.Service
        const saved = yield* PermissionSaved.Service
        const parsed = yield* ShellParse.scan(fixture.command, fixture.shell, "/project")
        const first = yield* service.ask(
          assertion({
            action: "shell",
            resources: parsed.commands.map((command) => command.resource),
            save: parsed.commands.map((command) => command.save),
          }),
        )
        expect(first.effect).toBe("ask")
        expect(yield* service.list()).toHaveLength(1)
        yield* service.reply({ requestID: first.id, reply: "always" })
        expect(yield* service.list()).toEqual([])
        expect((yield* saved.list({ projectID: Project.ID.global })).map((rule) => rule.resource).sort()).toEqual(
          [...fixture.grants[1]].sort(),
        )

        for (const command of [fixture.command, fixture.next]) {
          const parsed = yield* ShellParse.scan(command, fixture.shell, "/project")
          const result = yield* service.ask(
            assertion({
              action: "shell",
              resources: parsed.commands.map((command) => command.resource),
              save: parsed.commands.map((command) => command.save),
            }),
          )
          expect(result.effect, command).toBe(command === fixture.next ? fixture.nextEffect[1] : fixture.repeat[1]?.[1])
          if (result.effect === "ask") yield* service.reply({ requestID: result.id, reply: "once" })
          expect(yield* service.list()).toEqual([])
        }
      }),
    )
  }

  it.live("experimental.tool.auto deny requires a fresh decision and cannot be saved or auto-settled", () =>
    Effect.gen(function* () {
      yield* setup([
        { action: "*", resource: "*", effect: "allow" },
        { action: "read", resource: ".env", effect: "ask" },
      ])
      const service = yield* Permission.Service
      const saved = yield* PermissionSaved.Service
      yield* saved.add({ projectID: Project.ID.global, action: "shell", resources: ["git push *"] })
      yield* setPolicies(
        { action: "tool.use", resource: "shell:git push --force*", effect: "deny" },
        { action: "tool.use", resource: "shell:git *", effect: "allow" },
        { action: "experimental.tool.auto", resource: "shell:git push *", effect: "deny" },
        { action: "experimental.tool.auto", resource: "shell:git push --dry-run*", effect: "allow" },
      )

      // Allowed exception lifts experimental.tool.auto deny.
      expect((yield* service.ask(assertion({ action: "shell", resources: ["git push --dry-run"] }))).effect).toBe(
        "allow",
      )
      // Earlier tool.use deny is never weakened by a later experimental.tool.auto deny.
      yield* setPolicies(
        { action: "tool.use", resource: "shell:git push --force*", effect: "deny" },
        { action: "experimental.tool.auto", resource: "shell:git push *", effect: "deny" },
        { action: "experimental.tool.auto", resource: "shell:git push --dry-run*", effect: "allow" },
        { action: "tool.use", resource: "shell:git push origin*", effect: "allow" },
      )
      expect((yield* service.ask(assertion({ action: "shell", resources: ["git push --force"] }))).effect).toBe("deny")

      // Matching command forces a required ask with save stripped, ignoring saved approvals.
      const asked = yield* service.ask(
        assertion({
          id: Permission.ID.create("per_req"),
          action: "shell",
          resources: ["git push origin main"],
          save: ["git push *"],
        }),
      )
      expect(asked.effect).toBe("ask")
      const pending = yield* service.get(Permission.ID.create("per_req"))
      expect(pending?.metadata?.required).toBe(true)
      expect(pending?.save).toBeUndefined()

      // Required asks are not settled by another request's Always allow batch.
      const other = yield* service.ask(
        assertion({ id: Permission.ID.create("per_other"), action: "read", resources: [".env"], save: ["*"] }),
      )
      yield* service.reply({ requestID: other.id, reply: "always" })
      expect(yield* service.get(Permission.ID.create("per_req"))).toBeDefined()
      yield* service.reply({ requestID: asked.id, reply: "once" })

      // assertNotDenied only checks hard denies; Unattended still blocks required calls.
      yield* service.assertNotDenied(assertion({ action: "shell", resources: ["git push origin main"] }))
      const unattended = yield* service
        .ask(assertion({ action: "shell", resources: ["git push origin main"] }))
        .pipe(Effect.provideService(Permission.Unattended, [{ action: "*", resource: "*", effect: "allow" }]))
      expect(unattended.effect).toBe("deny")

      // Unanalyzable shell commands also require approval when a shell experimental.tool.auto deny exists.
      const opaque = yield* service.ask(
        assertion({
          id: Permission.ID.create("per_opaque"),
          action: "shell",
          resources: ["eval $CMD"],
          metadata: { reason: "dynamic command" },
        }),
      )
      expect(opaque.effect).toBe("ask")
      expect((yield* service.get(Permission.ID.create("per_opaque")))?.metadata?.required).toBe(true)
      yield* service.reply({ requestID: opaque.id, reply: "once" })

      // Unanalyzable shell commands also require approval when only a shell deny policy exists.
      yield* setPolicies({ action: "tool.use", resource: "shell:rm -rf *", effect: "deny" })
      const opaqueDeny = yield* service.ask(
        assertion({
          id: Permission.ID.create("per_opaque_deny"),
          action: "shell",
          resources: ["eval $CMD"],
          metadata: { reason: "dynamic command" },
        }),
      )
      expect(opaqueDeny.effect).toBe("ask")
      expect((yield* service.get(Permission.ID.create("per_opaque_deny")))?.metadata?.required).toBe(true)
      yield* service.reply({ requestID: opaqueDeny.id, reply: "once" })

      // A later broad allow lifts earlier shell denies for opaque commands too.
      yield* setPolicies(
        { action: "tool.use", resource: "shell:rm -rf *", effect: "deny" },
        { action: "tool.use", resource: "shell:*", effect: "allow" },
      )
      expect(
        (yield* service.ask(
          assertion({ action: "shell", resources: ["eval $CMD"], metadata: { reason: "dynamic command" } }),
        )).effect,
      ).toBe("allow")
    }),
  )

  it.live("experimental.permission.save deny blocks saving and saved replays without prompting allowed tools", () =>
    Effect.gen(function* () {
      yield* setup([
        { action: "*", resource: "*", effect: "allow" },
        { action: "shell", resource: "*", effect: "ask" },
        { action: "external_directory", resource: "*", effect: "ask" },
      ])
      const service = yield* Permission.Service
      const saved = yield* PermissionSaved.Service
      yield* saved.add({ projectID: Project.ID.global, action: "shell", resources: ["ls *"] })
      yield* saved.add({ projectID: Project.ID.global, action: "external_directory", resources: ["/other/*"] })
      yield* setPolicies(
        { action: "experimental.permission.save", resource: "*", effect: "deny" },
        { action: "experimental.permission.save", resource: "external_directory:*", effect: "allow" },
      )

      // Already-allowed tools stay allowed silently.
      expect((yield* service.ask(assertion({ action: "read", resources: ["src/index.ts"] }))).effect).toBe("allow")
      // Scoped allow lets external_directory keep its saved replay.
      expect(
        (yield* service.ask(assertion({ action: "external_directory", resources: ["/other/file.ts"] }))).effect,
      ).toBe("allow")
      // Denied shell ignores prior saved approval and strips save, without marking required.
      const asked = yield* service.ask(
        assertion({ id: Permission.ID.create("per_nosave"), action: "shell", resources: ["ls -la"], save: ["ls *"] }),
      )
      expect(asked.effect).toBe("ask")
      const pending = yield* service.get(Permission.ID.create("per_nosave"))
      expect(pending?.save).toBeUndefined()
      expect(pending?.metadata?.required).toBeUndefined()
      yield* service.reply({ requestID: asked.id, reply: "once" })
    }),
  )
})
