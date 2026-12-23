import { expect } from "bun:test"
import path from "node:path"
import { Effect } from "effect"
import { Directory, type Entry } from "@opencode/schema/config"
import { ConfigPluginSource } from "@opencode/core/config/plugin/source"
import { AppNodeBuilder } from "@opencode/core/effect/app-node-builder"
import { AbsolutePath } from "@opencode/core/schema"
import { FSUtil } from "@opencode/util/fs-util"
import { tmpdirScoped } from "../fixture/tmpdir"
import { testEffect } from "../lib/effect"

const it = testEffect(AppNodeBuilder.build(FSUtil.node))

const writeFiles = (root: string, files: Record<string, string>) =>
  Promise.all(Object.entries(files).map(([file, text]) => Bun.write(path.join(root, file), text)))

const scan = (root: string, project = false) =>
  Effect.gen(function* () {
    const fs = yield* FSUtil.Service
    const entries: readonly Entry[] = [
      new Directory({
        type: "directory",
        path: AbsolutePath.make(root),
        experimental: project ? undefined : { global: true },
        project: project || undefined,
      }),
    ]
    return yield* ConfigPluginSource.scan(fs, { directory: AbsolutePath.make(root) }, entries)
  })

it.live("project plugin directories never supply plugins", () =>
  Effect.gen(function* () {
    const tmp = yield* tmpdirScoped()
    const root = path.join(tmp.path, "root")
    yield* Effect.promise(() =>
      writeFiles(root, {
        "plugins/acme-code/index.ts": 'export default { id: "acme-code", async setup() {} }',
      }),
    )
    expect(yield* scan(root, true)).toEqual([])
  }),
)

it.live("portable plugin: rejects invalid manifests", () =>
  Effect.gen(function* () {
    const tmp = yield* tmpdirScoped()
    const root = path.join(tmp.path, "root")
    yield* Effect.promise(() =>
      writeFiles(root, {
        // The root file has no `$schema`, and no other location holds a qualified manifest.
        "plugins/acme-invalid/plugin.json": JSON.stringify({ name: "acme-invalid", version: "1.0.0" }),
        "plugins/acme-code/index.ts": 'export default { id: "acme-code", async setup() {} }',
      }),
    )
    const operations = yield* scan(root)
    // The unqualified portable directory adds nothing; the code plugin beside it is unaffected.
    expect(operations.map((operation) => path.basename(operation.target))).toEqual(["acme-code"])
  }),
)

it.live("portable plugin: coexists with code plugins", () =>
  Effect.gen(function* () {
    const tmp = yield* tmpdirScoped()
    const root = path.join(tmp.path, "root")
    const portable = path.join(root, "plugins/acme-portable")
    yield* Effect.promise(() =>
      writeFiles(root, {
        "plugins/acme-code/index.ts": 'export default { id: "acme-code", async setup() {} }',
        "plugins/acme-portable/.blackbean-plugin/plugin.json": JSON.stringify({
          name: "acme-portable",
          version: "1.0.0",
        }),
      }),
    )
    const operations = yield* scan(root)
    expect(operations.map((operation) => path.basename(operation.target))).toEqual(["acme-code", "acme-portable"])
    const adds = operations.filter((operation): operation is Extract<typeof operation, { type: "add" }> => {
      return operation.type === "add"
    })
    expect(adds.map((operation) => operation.target)).toEqual([path.join(root, "plugins/acme-code"), portable])
    // A portable directory's mtime comes from its manifest file.
    expect(adds.find((operation) => operation.target === portable)?.mtime).toBeGreaterThan(0)
  }),
)
