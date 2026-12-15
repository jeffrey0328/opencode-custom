import { expect } from "bun:test"
import { Session } from "@opencode/schema/session"
import { Effect, Schema } from "effect"
import { it } from "../../core/test/lib/effect"
import { ServerFetch } from "../src/fetch"

const SessionResponse = Schema.Struct({ data: Schema.toEncoded(Session.Info) })

it.live("arms, lists and cancels a session's watch through the experimental routes", () =>
  Effect.gen(function* () {
    const handler = yield* ServerFetch.make({
      app: { version: "test" },
      database: { path: ":memory:" },
      fs: { filewatcher: false },
    })
    const create = (title: string) =>
      Effect.promise(async () => {
        const response = await handler(
          new Request("http://opencode.local/api/session", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ title }),
          }),
        )
        expect(response.status).toBe(200)
        return Schema.decodeUnknownSync(SessionResponse)(await response.json()).data
      })
    const watcher = yield* create("Watcher")
    const watched = yield* create("Watched")
    const call = (method: string, path: string, body?: unknown) =>
      Effect.promise(() =>
        handler(
          new Request(`http://opencode.local${path}`, {
            method,
            headers: { "content-type": "application/json" },
            body: body === undefined ? undefined : JSON.stringify(body),
          }),
        ),
      )

    const armed = yield* call("POST", `/api/experimental/session/${watcher.id}/watch`, { watched: watched.id })
    expect(armed.status).toBe(200)
    expect(yield* Effect.promise(() => armed.json())).toMatchObject({
      data: { watcher: watcher.id, watched: watched.id },
    })
    const listed = yield* call("GET", `/api/experimental/session/${watcher.id}/watches`)
    expect(yield* Effect.promise(() => listed.json())).toMatchObject({ data: [{ watched: watched.id }] })

    const self = yield* call("POST", `/api/experimental/session/${watcher.id}/watch`, { watched: watcher.id })
    expect(self.status).toBe(400)
    const missing = yield* call("POST", `/api/experimental/session/${watcher.id}/watch`, { watched: Session.ID.create() })
    expect(missing.status).toBe(404)

    const cancelled = yield* call("DELETE", `/api/experimental/session/${watcher.id}/watch?watched=${watched.id}`)
    expect(cancelled.status).toBe(204)
    const after = yield* call("GET", `/api/experimental/session/${watcher.id}/watches`)
    expect(yield* Effect.promise(() => after.json())).toEqual({ data: [] })
  }).pipe(Effect.scoped),
)
