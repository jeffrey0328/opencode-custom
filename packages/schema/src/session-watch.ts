export * as SessionWatch from "./session-watch.js"

import { Schema } from "effect"
import { Session } from "./session.js"

/** One session waiting for another to finish a run. Fires once, then is gone. */
export interface Watch extends Schema.Schema.Type<typeof Watch> {}
export const Watch = Schema.Struct({
  watcher: Session.ID,
  watched: Session.ID,
  armed: Schema.Number,
}).annotate({ identifier: "SessionWatch" })
