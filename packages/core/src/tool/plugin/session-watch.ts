export * as SessionWatchTool from "./session-watch.js"

import type { Context } from "@opencode/plugin/effect/plugin"
import { Effect, Schema } from "effect"
import { Flag } from "../../flag.js"
import { Session } from "../../session.js"
import { toolFailure } from "../runtime.js"

export const Input = Schema.Struct({
  sessionID: Session.ID.annotate({ description: "The session to watch. Not this session." }),
})

export const Plugin = {
  id: "opencode.tool.session-watch",
  effect: Effect.fn("SessionWatchTool.Plugin")(function* (ctx: Context) {
    const sessions = yield* Session.Service
    const flags = yield* Flag.Service

    yield* ctx.tool
      .transform((editor) => {
        if (!flags.current().session_watch.enabled) return
        editor.add({
          name: "watch",
          description: [
            "Watch another session and get woken when it finishes its current run. Use this instead of polling or asking the user to tell you when it is done.",
            "When the watched session goes idle after a run, this session receives one notice with the outcome (completed, error or cancelled) and wakes. Success, failure and interruption all fire; a server shutdown does not.",
            "One-shot: the watch is gone after it fires. If you send the watched session more work or feedback, arm a new watch to hear about that run too.",
            "The watch survives a server restart. A session that finished while the server was down is reported on the next start.",
          ].join("\n"),
          input: Input,
          output: Schema.String,
          options: { namespace: "opencode.session", codemode: true },
          execute: (input, context) =>
            Effect.gen(function* () {
              yield* sessions.watch(context.sessionID, input.sessionID)
              return {
                output: `Watching session ${input.sessionID}. Finish your response; the notice wakes this session when it goes idle.`,
              }
            }).pipe(Effect.mapError(toolFailure(`Unable to watch session ${input.sessionID}`))),
        })
      })
      .pipe(Effect.orDie)
  }),
}
