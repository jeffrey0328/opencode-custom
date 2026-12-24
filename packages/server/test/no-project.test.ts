import fs from "fs/promises"
import path from "node:path"
import { expect } from "bun:test"
import { Effect } from "effect"
import { OpenCode } from "@opencode/client"
import { AbsolutePath } from "@opencode/schema/schema"
import { Global } from "@opencode/util/global"
import { tmpdirScoped } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { serveRoutes } from "./fixture/routes"

it.live("keeps conversations with no project in their own folders, under the root the user chose", () =>
  Effect.gen(function* () {
    const tmp = yield* tmpdirScoped("no-project-")
    const home = path.join(tmp.path, "home")
    const server = yield* serveRoutes(
      { database: { path: path.join(tmp.path, "history.db") }, fs: { filewatcher: false }, models: { fetch: false } },
      [
        Global.node.replace(
          Global.layerWith({
            home,
            data: path.join(tmp.path, "data"),
            cache: path.join(tmp.path, "cache"),
            config: path.join(tmp.path, "config"),
            state: path.join(tmp.path, "state"),
            tmp: path.join(tmp.path, "tmp"),
            bin: path.join(tmp.path, "bin"),
            log: path.join(tmp.path, "log"),
            repos: path.join(tmp.path, "repos"),
          }),
        ),
      ],
    )
    const client = OpenCode.make({
      baseUrl: "http://opencode.local",
      fetch: Object.assign(
        (input: string | URL | Request, init?: RequestInit) => server.handler(new Request(input, init)),
        { preconnect: fetch.preconnect },
      ),
    })
    const fallback = path.join(home, "Documents", "No Project")
    const chosen = path.join(tmp.path, "chats")
    const exists = (directory: string) =>
      fs.stat(directory).then(
        () => true,
        () => false,
      )
    const converse = async () => {
      const { directory } = await client.experimental.project.createUnassigned()
      return client.session.create({ location: { directory } })
    }

    yield* Effect.promise(async () => {
      // Looking up the folders, as picking "No project" or reloading does, creates no conversation folder.
      expect(await client.experimental.project.unassigned()).toEqual({
        directory: AbsolutePath.make(fallback),
        defaultDirectory: AbsolutePath.make(fallback),
        roots: [AbsolutePath.make(fallback)],
      })
      expect(await exists(fallback)).toBe(false)
      expect((await client.experimental.project.prepareUnassigned()).directory).toBe(AbsolutePath.make(fallback))
      expect(await fs.readdir(fallback)).toEqual([])

      const first = await converse()
      const second = await converse()
      expect(path.dirname(path.dirname(first.location.directory))).toBe(fallback)
      expect(second.location.directory).not.toBe(first.location.directory)
      expect([first.projectID, second.projectID]).toEqual(["global", "global"])

      await client.experimental.config.update({ experimental: { no_project: { directory: chosen } } })
      expect((await client.experimental.project.unassigned()).roots.map(String)).toEqual([chosen, fallback])
      const moved = await converse()
      expect(path.dirname(path.dirname(moved.location.directory))).toBe(chosen)
      expect(moved.projectID).toBe("global")

      await client.experimental.config.update({ experimental: { no_project: { directory: null } } })
      expect((await client.experimental.project.unassigned()).roots.map(String)).toEqual([fallback, chosen])
      // A conversation in a root that was replaced still has no project.
      const kept = await client.session.create({ location: { directory: moved.location.directory } })
      expect(kept.projectID).toBe("global")
      // None of those folders is listed as a project.
      expect((await client.project.list()).filter((project) => project.canonical.startsWith(tmp.path))).toEqual([])
    })
  }),
)
