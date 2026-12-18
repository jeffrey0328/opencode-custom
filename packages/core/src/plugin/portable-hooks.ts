export * as PluginPortableHooks from "./portable-hooks.js"

import type { Context } from "@opencode/plugin/effect/plugin"
import { PromptRejectedError } from "@opencode/schema/prompt-rejected"
import { Tool } from "@opencode/schema/tool"
import { Effect, Option, Predicate, Schema, Stream } from "effect"
import { spawn } from "node:child_process"
import { readFile } from "node:fs/promises"
import path from "path"

const EVENTS = ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "SessionEnd"] as const
type Event = (typeof EVENTS)[number]

const MAX_CAPTURE = 1024 * 1024
const DEFAULT_TIMEOUT = 60

export type Hook = {
  readonly event: Event
  readonly matcher: string | undefined
  readonly command: readonly string[]
  readonly timeout: number
}

const Json = Schema.fromJsonString(Schema.Struct({ hooks: Schema.Record(Schema.String, Schema.Unknown) }))
const decodeFile = Schema.decodeUnknownOption(Json)
const decodeGroup = Schema.decodeUnknownOption(
  Schema.Struct({ matcher: Schema.optional(Schema.String), hooks: Schema.Unknown }),
)
const decodeEntry = Schema.decodeUnknownOption(
  Schema.Struct({
    type: Schema.Literal("command"),
    command: Schema.Union([Schema.NonEmptyArray(Schema.String), Schema.String]),
    timeout: Schema.optional(Schema.Number),
  }),
)
const decodeItems = Schema.decodeUnknownOption(Schema.Array(Schema.Unknown))

export async function config(directory: string): Promise<Hook[]> {
  const root = path.resolve(directory)
  const text = await readFile(path.join(root, "hooks", "hooks.json"), "utf8").catch(() => undefined)
  const file = text === undefined ? undefined : Option.getOrUndefined(decodeFile(text))
  if (file === undefined) return []
  return EVENTS.flatMap((event) =>
    items(file.hooks[event]).flatMap((value) => {
      const group = Option.getOrUndefined(decodeGroup(value))
      if (group === undefined) return []
      const matcher = event === "PreToolUse" || event === "PostToolUse" ? group.matcher || undefined : undefined
      if (matcher !== undefined && regexp(matcher) === undefined) return []
      return items(group.hooks).flatMap((item) => {
        const hook = hookFrom(event, matcher, item, root)
        return hook === undefined ? [] : [hook]
      })
    }),
  )
}

export function register(host: Context, directory: string, hooks: readonly Hook[]) {
  const root = path.resolve(directory)
  const cwd = host.location.directory
  const run = Effect.fnUntraced(function* (event: Event, input: object, tool?: string) {
    for (const hook of hooks) {
      if (hook.event !== event || !matches(hook, tool)) continue
      const reason = yield* execute(hook, root, input)
      if (reason !== undefined) return reason
    }
    return undefined
  })

  return Effect.gen(function* () {
    yield* host.event.subscribe({ types: ["session.created"] }).pipe(
      Stream.runForEach((event) =>
        run("SessionStart", { hook_event_name: "SessionStart", session_id: event.data.sessionID, cwd }),
      ),
      Effect.catch((error) => Effect.logWarning("SessionStart hooks stopped", error)),
      Effect.forkScoped({ startImmediately: true }),
    )
    yield* host.session.hook("prompt", (event) =>
      Effect.gen(function* () {
        const reason = yield* run("UserPromptSubmit", {
          hook_event_name: "UserPromptSubmit",
          session_id: event.sessionID,
          cwd,
          prompt: event.prompt.text,
        })
        if (reason !== undefined) return yield* new PromptRejectedError({ message: reason })
      }),
    )
    yield* host.tool.hook("execute.before", (event) =>
      Effect.gen(function* () {
        const reason = yield* run(
          "PreToolUse",
          {
            hook_event_name: "PreToolUse",
            session_id: event.sessionID,
            cwd,
            tool_name: event.tool,
            tool_input: event.input,
          },
          event.tool,
        )
        if (reason !== undefined) return yield* new Tool.Error({ message: reason })
      }),
    )
    yield* host.tool.hook("execute.after", (event) =>
      run(
        "PostToolUse",
        {
          hook_event_name: "PostToolUse",
          session_id: event.sessionID,
          cwd,
          tool_name: event.tool,
          tool_input: event.input,
          ...responseField(event.status === "completed" ? event.result : event.error),
        },
        event.tool,
      ).pipe(Effect.asVoid),
    )
    yield* host.session.hook("experimental.idle", (event) =>
      run("SessionEnd", { hook_event_name: "SessionEnd", session_id: event.sessionID, cwd }).pipe(Effect.asVoid),
    )
  })
}

const execute = (hook: Hook, root: string, input: object) =>
  Effect.callback<string | undefined>((resume) => {
    const warn = (message: string) => Effect.logWarning(message, { event: hook.event, command: hook.command[0] })
    const body = serialized(input)
    if (body === undefined) {
      resume(warn("hook event could not be serialized").pipe(Effect.as(undefined)))
      return
    }
    const [executable = "", ...args] = hook.command
    const child = spawn(executable, args, {
      cwd: root,
      shell: false,
      env: { ...process.env, CLAUDE_PLUGIN_ROOT: root },
      stdio: ["pipe", "pipe", "pipe"],
    })
    let stdout = Buffer.alloc(0)
    let stderr = Buffer.alloc(0)
    let settled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const finish = (effect: Effect.Effect<string | undefined>) => {
      if (settled) return
      settled = true
      if (timer !== undefined) clearTimeout(timer)
      resume(effect)
    }
    child.stdout.on("data", (chunk: Buffer) => {
      if (stdout.length < MAX_CAPTURE) stdout = Buffer.concat([stdout, chunk.subarray(0, MAX_CAPTURE - stdout.length)])
    })
    child.stderr.on("data", (chunk: Buffer) => {
      if (stderr.length < MAX_CAPTURE) stderr = Buffer.concat([stderr, chunk.subarray(0, MAX_CAPTURE - stderr.length)])
    })
    child.stdin.on("error", (error) => {
      child.kill()
      finish(warn(`hook stdin failed: ${error.message}`).pipe(Effect.as(undefined)))
    })
    child.on("error", (error) => finish(warn(`hook failed to start: ${error.message}`).pipe(Effect.as(undefined))))
    child.on("close", (code) => {
      if (code === 0) return finish(Effect.succeed(undefined))
      if (code === 2) {
        const reason = stderr.toString("utf8").trim() || stdout.toString("utf8").trim() || "Blocked by hook"
        return finish(Effect.succeed(reason))
      }
      finish(warn(`hook exited with ${code ?? "a signal"}`).pipe(Effect.as(undefined)))
    })
    timer = setTimeout(() => {
      child.kill()
      finish(warn(`hook timed out after ${hook.timeout}s`).pipe(Effect.as(undefined)))
    }, hook.timeout * 1000)
    child.stdin.end(body)
    return Effect.sync(() => {
      if (settled) return
      settled = true
      if (timer !== undefined) clearTimeout(timer)
      child.kill()
    })
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.logWarning("hook failed", { event: hook.event, cause }).pipe(Effect.as(undefined)),
    ),
  )

function serialized(input: object) {
  try {
    return JSON.stringify(input)
  } catch {
    return undefined
  }
}

function hookFrom(event: Event, matcher: string | undefined, value: unknown, root: string): Hook | undefined {
  const entry = Option.getOrUndefined(decodeEntry(value))
  if (entry === undefined) return undefined
  const tokens = Predicate.isString(entry.command) ? split(entry.command) : entry.command
  const command = resolveCommand(tokens, root)
  const timeout = entry.timeout ?? DEFAULT_TIMEOUT
  const [first] = command ?? []
  if (command === undefined || !first || !(timeout > 0) || !Number.isFinite(timeout)) return undefined
  return { event, matcher, command, timeout }
}

// Quoted arguments keep their spaces; variables and globs are not expanded, and no shell is involved.
function split(command: string) {
  return [...command.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((match) => match[1] ?? match[2] ?? match[3] ?? "")
}

// Returns undefined when a relative token would leave the package root.
function resolveCommand(tokens: readonly string[], root: string) {
  const values = tokens.map((token) => token.replaceAll("${CLAUDE_PLUGIN_ROOT}", root))
  const inside = values.every((value) => !isRelative(value) || within(root, path.resolve(root, value)))
  if (!inside) return undefined
  return values.map((value) => (isRelative(value) ? path.resolve(root, value) : value))
}

function isRelative(token: string) {
  return token === "." || token === ".." || token.startsWith("./") || token.startsWith("../")
}

function within(root: string, target: string) {
  const relative = path.relative(root, target)
  return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)
}

function regexp(source: string) {
  try {
    return new RegExp(source)
  } catch {
    return undefined
  }
}

function matches(hook: Hook, tool: string | undefined) {
  return hook.matcher === undefined || tool === undefined || new RegExp(hook.matcher).test(tool)
}

function responseField(value: unknown): { readonly tool_response?: unknown } {
  try {
    JSON.stringify(value)
  } catch {
    return {}
  }
  return { tool_response: value }
}

function items(value: unknown): readonly unknown[] {
  return Option.getOrUndefined(decodeItems(value)) ?? []
}
