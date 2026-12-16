// Background callbacks arrive as synthetic messages carrying a `<background-result …>` report. The timeline reads
// them as one inline callback card, so the report is parsed here, once per message object, and the renderers only
// read the parsed entries. The model-side receive protocol and the core delivery stay untouched.

import { Option, Predicate, Schema } from "effect"
import type { JsonValue, SessionMessageInfo } from "@opencode/client/promise"
import { TimelineRow } from "./timeline-row"

/** The entry categories the callback card lists, by where the callback came from. */
export type CallbackKind = "subagent" | "shell" | "webhook" | "session" | "generation"

export type CallbackState = "running" | "completed" | "error" | "cancelled"

export type CallbackEntry = {
  messageID: string
  kind: CallbackKind
  state: CallbackState
  time: number
  /** The report body: the child's reply, the command output tail, the event batch or the job result. */
  body: string
  /** A subagent task description, event name, job name or watched-session notice: the message description. */
  title?: string
  agent?: string
  childID?: string
  /** A background command. */
  command?: string
  shellID?: string
  exitCode?: number
  /** A generation job: image, video or script. */
  type?: "image" | "video" | "script"
  jobID?: string
  /** A watched session that finished its run. */
  watched?: string
  /** Watched provider event ids behind a webhook callback. */
  events?: readonly string[]
}

const TAG = /^<background-result\s([^>]*)>/

const ATTRIBUTE = /([\w-]+)="([^"]*)"/g

const EXIT_CODE = /Exit code: (-?\d+)/

const parsed = new WeakMap<SessionMessageInfo, CallbackEntry | undefined>()

/** The callback entry a synthetic message reports, or undefined when it is not a background callback. */
export function callbackEntry(message: SessionMessageInfo): CallbackEntry | undefined {
  if (message.type !== "synthetic") return undefined

  const cached = parsed.get(message)

  if (cached !== undefined || parsed.has(message)) return cached

  const entry = parse(message)
  parsed.set(message, entry)

  return entry
}

/** Whether a message belongs in the callback card, for the projections that group callbacks into one row. */
export function isCallbackMessage(message: SessionMessageInfo): boolean {
  return callbackEntry(message) !== undefined
}

/**
 * Turns the notice rows of background callbacks into callback rows and stacks consecutive ones into a single card
 * row, so several callbacks read as one list instead of a run of notices.
 */
export function stackCallbackRows(
  rows: TimelineRow.TimelineRow[],
  messageByID: ReadonlyMap<string, SessionMessageInfo>,
): TimelineRow.TimelineRow[] {
  return rows.reduce<TimelineRow.TimelineRow[]>((result, row) => {
    if (Predicate.isTagged(row, "Notice")) {
      const message = messageByID.get(row.messageID)

      if (message && isCallbackMessage(message)) {
        const previous = result.at(-1)

        if (Predicate.isTagged(previous, "Callback")) {
          result[result.length - 1] = new TimelineRow.Callback({
            userMessageID: previous.userMessageID,
            messageIDs: [...previous.messageIDs, row.messageID],
          })

          return result
        }

        result.push(new TimelineRow.Callback({ userMessageID: row.userMessageID, messageIDs: [row.messageID] }))

        return result
      }
    }

    result.push(row)

    return result
  }, [])
}

function parse(message: Extract<SessionMessageInfo, { type: "synthetic" }>): CallbackEntry | undefined {
  const source = message.metadata?.source

  if (!Predicate.isString(source)) return undefined

  const state = stateOf(message.metadata?.state)
  const attributes = attributesOf(message.text)

  const base = {
    messageID: message.id,
    state,
    time: message.time.created,
    body: bodyOf(message.text),
    title: text(message.description) ?? attributes.description,
  }

  switch (source) {
    case "subagent":
      return {
        ...base,
        kind: "subagent",
        agent: text(message.metadata?.agent),
        childID: text(message.metadata?.childID),
      }

    case "shell":
      return {
        ...base,
        kind: "shell",
        command: attributes.command,
        shellID: text(message.metadata?.shellID),
        exitCode: exitCode(message.metadata, base.body),
      }

    case "generate_image":
    case "generate_video":
      return {
        ...base,
        kind: "generation",
        type: source === "generate_image" ? "image" : "video",
        jobID: text(message.metadata?.jobID) ?? attributes.id,
      }

    case "codemode":
      return { ...base, kind: "generation", type: "script", jobID: text(message.metadata?.jobID) ?? attributes.id }

    case "session.watch":
      return { ...base, kind: "session", watched: text(message.metadata?.watched) ?? attributes.sessionID }

    case "console.watch": {
      const events = message.metadata?.events

      return {
        ...base,
        kind: "webhook",
        events: Array.isArray(events) ? events.filter(Predicate.isString) : undefined,
      }
    }

    default:
      return undefined
  }
}

function stateOf(value: JsonValue | undefined): CallbackState {
  if (value === "error" || value === "cancelled" || value === "running") return value

  return "completed"
}

function attributesOf(text: string) {
  const head = text.match(TAG)?.[1] ?? ""

  return Object.fromEntries([...head.matchAll(ATTRIBUTE)].map((match) => [match[1]!, match[2]!]))
}

function bodyOf(text: string): string {
  // A report wraps its body in one tag; older rows wrap it in the kind's own tag.
  const wrapped = text.match(/^<([\w-]+)\s[^>]*>([\s\S]*)<\/\1>\s*$/)

  if (wrapped) return wrapped[2]!.trim()

  const start = text.indexOf(">")

  if (start < 0) return text.trim()

  const end = text.lastIndexOf("</background-result>")

  return (end < 0 ? text.slice(start + 1) : text.slice(start + 1, end)).trim()
}

function exitCode(metadata: Record<string, JsonValue> | undefined, body: string): number | undefined {
  const exit = Option.getOrUndefined(Schema.decodeUnknownOption(Schema.Number)(metadata?.exit))

  if (exit !== undefined) return exit

  const match = body.match(EXIT_CODE)

  return match ? Number(match[1]) : undefined
}

function text(value: JsonValue | undefined): string | undefined {
  return Predicate.isString(value) && value ? value : undefined
}