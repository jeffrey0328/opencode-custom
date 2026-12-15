import { describe, expect, test } from "bun:test"
import fs from "fs"
import os from "os"
import path from "path"
import { pathToFileURL } from "url"
import { Context, Effect, Layer } from "effect"
import { Global } from "../src/global.js"

describe("global", () => {
  test("parallel starts import the old config once and never replace user edits", async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "blackbean-upgrade-"))
    const source = path.join(home, ".config", "opencode")
    const config = path.join(home, ".blackbean")
    const skill = path.join("skills", "sample", "SKILL.md")
    const start = (target: string) =>
      Effect.runPromise(
        Effect.scoped(
          Layer.build(
            Global.layerWith({
              home,
              config: target,
              data: home,
              state: home,
              log: home,
              bin: home,
              repos: home,
              tmp: home,
            }),
          ),
        ),
      )
    try {
      fs.mkdirSync(path.dirname(path.join(source, skill)), { recursive: true })
      fs.writeFileSync(path.join(source, skill), "example")
      fs.writeFileSync(path.join(source, "opencode.jsonc"), "// original\n{}")
      // A skill keeps its repository history: the import carries `.git` even when its objects are
      // read-only, the way Git writes them.
      const gitHead = path.join("skills", "sample", ".git", "HEAD")
      const gitObject = path.join("skills", "sample", ".git", "objects", "pack", "pack-1.pack")
      fs.mkdirSync(path.dirname(path.join(source, gitHead)), { recursive: true })
      fs.writeFileSync(path.join(source, gitHead), "ref: refs/heads/main\n")
      fs.mkdirSync(path.dirname(path.join(source, gitObject)), { recursive: true })
      fs.writeFileSync(path.join(source, gitObject), "object")
      fs.chmodSync(path.join(source, gitObject), 0o444)
      const custom = path.join(home, "other")
      await start(custom)
      expect(fs.readdirSync(custom)).toEqual([])
      expect(fs.existsSync(config)).toBe(false)
      await Promise.all([start(config), start(config)])
      expect(fs.readFileSync(path.join(config, skill), "utf8")).toBe("example")
      expect(fs.readFileSync(path.join(config, "opencode.jsonc"), "utf8")).toBe("// original\n{}")
      expect(fs.readFileSync(path.join(config, gitHead), "utf8")).toBe("ref: refs/heads/main\n")
      expect(fs.readFileSync(path.join(config, gitObject), "utf8")).toBe("object")
      fs.writeFileSync(path.join(config, "opencode.jsonc"), "{}")
      fs.unlinkSync(path.join(config, skill))
      await start(config)
      expect(fs.existsSync(path.join(config, skill))).toBe(false)
      expect(fs.readFileSync(path.join(config, "opencode.jsonc"), "utf8")).toBe("{}")
      expect(fs.readFileSync(path.join(source, "opencode.jsonc"), "utf8")).toBe("// original\n{}")
    } finally {
      fs.rmSync(home, { recursive: true, force: true })
    }
  })

  test("first launch imports old data and state into .blackbean once and keeps the originals", async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "blackbean-data-upgrade-"))
    const bean = path.join(home, ".blackbean")
    const oldData = path.join(home, ".local", "share", "opencode")
    const oldState = path.join(home, ".local", "state", "opencode")
    const start = () =>
      Effect.runPromise(
        Effect.scoped(
          Layer.build(
            Global.layerWith({
              home,
              config: bean,
              data: path.join(bean, "data"),
              cache: path.join(bean, "cache"),
              state: path.join(bean, "state"),
              log: path.join(bean, "data", "log"),
              bin: path.join(bean, "cache", "bin"),
              repos: path.join(bean, "data", "repos"),
              tmp: path.join(home, "tmp"),
            }),
          ),
        ),
      )
    try {
      fs.mkdirSync(path.join(oldData, "log"), { recursive: true })
      fs.writeFileSync(path.join(oldData, "opencode.db"), "database")
      fs.writeFileSync(path.join(oldData, "log", "a.log"), "log")
      // A cached clone keeps its repository history: the import carries its `.git`.
      const cloneHead = path.join("repos", "acme", "repo", ".git", "HEAD")
      const cloneObject = path.join("repos", "acme", "repo", ".git", "objects", "pack", "pack-1.pack")
      fs.mkdirSync(path.dirname(path.join(oldData, cloneHead)), { recursive: true })
      fs.writeFileSync(path.join(oldData, cloneHead), "ref: refs/heads/main\n")
      fs.mkdirSync(path.dirname(path.join(oldData, cloneObject)), { recursive: true })
      fs.writeFileSync(path.join(oldData, cloneObject), "object")
      fs.mkdirSync(oldState, { recursive: true })
      fs.writeFileSync(path.join(oldState, "service.json"), "{}")
      await start()
      expect(fs.readFileSync(path.join(bean, "data", "opencode.db"), "utf8")).toBe("database")
      expect(fs.readFileSync(path.join(bean, "data", "log", "a.log"), "utf8")).toBe("log")
      expect(fs.readFileSync(path.join(bean, "state", "service.json"), "utf8")).toBe("{}")
      expect(fs.readFileSync(path.join(bean, "data", cloneHead), "utf8")).toBe("ref: refs/heads/main\n")
      expect(fs.readFileSync(path.join(bean, "data", cloneObject), "utf8")).toBe("object")
      // Originals stay untouched, and a second launch never replaces user edits in the new tree.
      fs.writeFileSync(path.join(bean, "data", "opencode.db"), "edited")
      await start()
      expect(fs.readFileSync(path.join(bean, "data", "opencode.db"), "utf8")).toBe("edited")
      expect(fs.readFileSync(path.join(oldData, "opencode.db"), "utf8")).toBe("database")
    } finally {
      fs.rmSync(home, { recursive: true, force: true })
    }
  })

  test("importing the module does not create directories", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "opencode-global-import-"))
    const directories = ["data", "cache", "config", "state", "tmp"].map((directory) => path.join(root, directory))
    const module = pathToFileURL(path.join(import.meta.dir, "../src/global.ts")).href
    const result = Bun.spawnSync({
      cmd: [process.execPath, "-e", `const { Global } = await import(${JSON.stringify(module)}); void Global.Path.tmp`],
      env: {
        ...process.env,
        XDG_DATA_HOME: directories[0],
        XDG_CACHE_HOME: directories[1],
        XDG_CONFIG_HOME: directories[2],
        XDG_STATE_HOME: directories[3],
        // os.tmpdir() reads TMPDIR on POSIX and TEMP on Windows.
        TMPDIR: directories[4],
        TEMP: directories[4],
      },
      stderr: "pipe",
    })

    expect(result.exitCode, result.stderr.toString()).toBe(0)
    directories.forEach((directory) => expect(fs.existsSync(path.join(directory, "opencode"))).toBe(false))
    fs.rmSync(root, { recursive: true, force: true })
  })

  test("building layerWith creates service directories and preserves an explicit tmp", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "opencode-global-layer-"))
    const directories = {
      data: path.join(root, "data"),
      config: path.join(root, "config"),
      state: path.join(root, "state"),
      log: path.join(root, "log"),
      bin: path.join(root, "bin"),
      repos: path.join(root, "repos"),
      tmp: path.join(root, "nested", "..", "tmp"),
    }

    const context = await Effect.runPromise(Effect.scoped(Layer.build(Global.layerWith(directories))))

    Object.values(directories).forEach((directory) => expect(fs.statSync(directory).isDirectory()).toBe(true))
    expect(Context.get(context, Global.Service).tmp).toBe(directories.tmp)
    fs.rmSync(root, { recursive: true, force: true })
  })

  test("building a layer with default tmp creates and canonicalizes it", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "opencode-global-layer-"))
    const directories = ["data", "cache", "config", "state", "tmp"].map((directory) => path.join(root, directory))
    const module = pathToFileURL(path.join(import.meta.dir, "../src/global.ts")).href
    const result = Bun.spawnSync({
      cmd: [
        process.execPath,
        "-e",
        `
          import { Context, Effect, Layer } from "effect"
          const { Global } = await import(${JSON.stringify(module)})
          const context = await Effect.runPromise(Effect.scoped(Layer.build(Global.layerWith({}))))
          process.stdout.write(Context.get(context, Global.Service).tmp)
        `,
      ],
      cwd: path.join(import.meta.dir, ".."),
      env: {
        ...process.env,
        XDG_DATA_HOME: directories[0],
        XDG_CACHE_HOME: directories[1],
        XDG_CONFIG_HOME: directories[2],
        XDG_STATE_HOME: directories[3],
        // os.tmpdir() reads TMPDIR on POSIX and TEMP on Windows.
        TMPDIR: directories[4],
        TEMP: directories[4],
      },
      stdout: "pipe",
      stderr: "pipe",
    })

    expect(result.exitCode, result.stderr.toString()).toBe(0)
    // The layer canonicalizes through the native realpath, which on Windows also expands 8.3 short
    // names such as RUNNER~1 that the JavaScript realpathSync leaves in place.
    expect(result.stdout.toString()).toBe(fs.realpathSync.native(path.join(directories[4], "opencode")))
    const created = [
      path.join(directories[0], "opencode"),
      path.join(directories[1], "opencode", "bin"),
      path.join(directories[2], "opencode"),
      path.join(directories[3], "opencode"),
      path.join(directories[0], "opencode", "log"),
      path.join(directories[0], "opencode", "repos"),
      path.join(directories[4], "opencode"),
    ]
    created.forEach((directory) => expect(fs.statSync(directory).isDirectory()).toBe(true))
    fs.rmSync(root, { recursive: true, force: true })
  })

  test("the log file written before the first launch does not skip the import", async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "blackbean-log-first-"))
    const bean = path.join(home, ".blackbean")
    const oldConfig = path.join(home, ".config", "opencode")
    const oldData = path.join(home, ".local", "share", "opencode")
    const log = path.join(bean, "data", "log", "opencode.log")
    try {
      fs.mkdirSync(oldConfig, { recursive: true })
      fs.writeFileSync(path.join(oldConfig, "opencode.jsonc"), "// original\n{}")
      fs.mkdirSync(oldData, { recursive: true })
      fs.writeFileSync(path.join(oldData, "opencode.db"), "database")
      fs.mkdirSync(path.dirname(log), { recursive: true })
      fs.writeFileSync(log, "startup")
      await start(home, beanRoots(home))
      expect(fs.readFileSync(path.join(bean, "opencode.jsonc"), "utf8")).toBe("// original\n{}")
      expect(fs.readFileSync(path.join(bean, "data", "opencode.db"), "utf8")).toBe("database")
      expect(fs.readFileSync(log, "utf8")).toBe("startup")
    } finally {
      fs.rmSync(home, { recursive: true, force: true })
    }
  })

  test("a half imported home is completed and later deletions are not revived", async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "blackbean-half-imported-"))
    const bean = path.join(home, ".blackbean")
    const oldData = path.join(home, ".local", "share", "opencode")
    const oldState = path.join(home, ".local", "state", "opencode")
    const log = path.join(bean, "data", "log", "opencode.log")
    try {
      fs.mkdirSync(oldData, { recursive: true })
      fs.writeFileSync(path.join(oldData, "opencode.db"), "database")
      fs.mkdirSync(path.join(oldData, "storage"), { recursive: true })
      fs.writeFileSync(path.join(oldData, "storage", "session.json"), "session")
      // The merge into an existing target carries `.git` too, read-only objects included.
      const mergedGitObject = path.join("storage", "repo", ".git", "objects", "pack", "pack-1.pack")
      fs.mkdirSync(path.dirname(path.join(oldData, mergedGitObject)), { recursive: true })
      fs.writeFileSync(path.join(oldData, mergedGitObject), "object")
      fs.chmodSync(path.join(oldData, mergedGitObject), 0o444)
      fs.mkdirSync(oldState, { recursive: true })
      fs.writeFileSync(path.join(oldState, "service.json"), "moved")
      fs.writeFileSync(path.join(oldState, "extra.json"), "extra")
      // The state import already ran, and the data directory holds only what the log file created.
      fs.mkdirSync(path.join(bean, "state"), { recursive: true })
      fs.writeFileSync(path.join(bean, "state", "service.json"), "moved")
      fs.mkdirSync(path.dirname(log), { recursive: true })
      fs.writeFileSync(log, "startup")
      await start(home, beanRoots(home))
      expect(fs.readFileSync(path.join(bean, "data", "opencode.db"), "utf8")).toBe("database")
      expect(fs.readFileSync(path.join(bean, "data", "storage", "session.json"), "utf8")).toBe("session")
      expect(fs.readFileSync(path.join(bean, "data", mergedGitObject), "utf8")).toBe("object")
      expect(fs.readFileSync(path.join(bean, "state", "extra.json"), "utf8")).toBe("extra")
      expect(fs.readFileSync(path.join(bean, "state", "service.json"), "utf8")).toBe("moved")
      fs.rmSync(path.join(bean, "data", "opencode.db"))
      fs.rmSync(path.join(bean, "data", "storage"), { recursive: true })
      await start(home, beanRoots(home))
      expect(fs.existsSync(path.join(bean, "data", "opencode.db"))).toBe(false)
      expect(fs.existsSync(path.join(bean, "data", "storage"))).toBe(false)
    } finally {
      fs.rmSync(home, { recursive: true, force: true })
    }
  })

  test("isolated recursive import preserves repositories, database groups, and links", async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "blackbean-recursive-"))
    const source = path.join(home, ".config", "opencode")
    const target = path.join(home, ".blackbean")
    const outside = path.join(home, "outside")
    const write = (root: string, name: string, content: string) => {
      const file = path.join(root, name)
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, content)
    }
    try {
      write(source, "plugins/shared/old.js", "old")
      write(source, "plugins/shared/keep.js", "source")
      write(target, "plugins/shared/keep.js", "target")
      write(source, "plugins/new-repo/.git/HEAD", "source head")
      write(source, "plugins/existing-repo/.git/HEAD", "source head")
      write(source, "plugins/existing-repo/new.js", "source")
      write(target, "plugins/existing-repo/.git/HEAD", "target head")
      write(source, "plugins/other-repo/.git/HEAD", "source head")
      write(source, "plugins/other-repo/.git/objects/pack/pack-1.pack", "source object")
      write(source, "plugins/other-repo/keep.js", "source")
      write(source, "plugins/other-repo/missing.js", "source")
      write(target, "plugins/other-repo/keep.js", "target")
      write(source, "data/store.db", "source database")
      write(source, "data/store.db-wal", "source wal")
      write(target, "data/store.db", "target database")
      write(source, "data/other.sqlite", "source database")
      write(target, "data/other.sqlite-shm", "target shm")
      write(source, "links/blocked/new.js", "source")
      write(outside, "keep.js", "outside")
      fs.mkdirSync(path.join(target, "links"), { recursive: true })
      fs.symlinkSync(outside, path.join(target, "links", "blocked"), "junction")
      fs.symlinkSync(outside, path.join(source, "links", "source-link"), "junction")
      await start(home, { config: target })
      expect(fs.readFileSync(path.join(target, "plugins/shared/old.js"), "utf8")).toBe("old")
      expect(fs.readFileSync(path.join(target, "plugins/shared/keep.js"), "utf8")).toBe("target")
      expect(fs.readFileSync(path.join(target, "plugins/new-repo/.git/HEAD"), "utf8")).toBe("source head")
      expect(fs.readFileSync(path.join(target, "plugins/existing-repo/.git/HEAD"), "utf8")).toBe("target head")
      expect(fs.existsSync(path.join(target, "plugins/existing-repo/new.js"))).toBe(false)
      expect(fs.readFileSync(path.join(target, "plugins/other-repo/.git/HEAD"), "utf8")).toBe("source head")
      expect(fs.readFileSync(path.join(target, "plugins/other-repo/.git/objects/pack/pack-1.pack"), "utf8")).toBe(
        "source object",
      )
      expect(fs.readFileSync(path.join(target, "plugins/other-repo/keep.js"), "utf8")).toBe("target")
      expect(fs.readFileSync(path.join(target, "plugins/other-repo/missing.js"), "utf8")).toBe("source")
      expect(fs.readFileSync(path.join(target, "data/store.db"), "utf8")).toBe("target database")
      expect(fs.existsSync(path.join(target, "data/store.db-wal"))).toBe(false)
      expect(fs.existsSync(path.join(target, "data/other.sqlite"))).toBe(false)
      expect(fs.existsSync(path.join(outside, "new.js"))).toBe(false)
      expect(fs.existsSync(path.join(target, "links/source-link"))).toBe(false)
      fs.rmSync(path.join(target, "plugins/shared/old.js"))
      fs.rmSync(path.join(target, "plugins/other-repo/.git"), { recursive: true })
      await start(home, { config: target })
      expect(fs.existsSync(path.join(target, "plugins/shared/old.js"))).toBe(false)
      expect(fs.existsSync(path.join(target, "plugins/other-repo/.git"))).toBe(false)
    } finally {
      fs.rmSync(home, { recursive: true, force: true })
    }
  })

  test("a service still running from the old state defers the data import", async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "blackbean-data-running-"))
    const bean = path.join(home, ".blackbean")
    const oldData = path.join(home, ".local", "share", "opencode")
    const oldState = path.join(home, ".local", "state", "opencode")
    const credential = "Basic " + Buffer.from("opencode:secret").toString("base64")
    const server = Bun.serve({
      port: 0,
      fetch: (request) =>
        request.headers.get("authorization") === credential
          ? Response.json({ version: "0.0.0-old", pid: process.pid })
          : new Response("unauthorized", { status: 401 }),
    })
    try {
      fs.mkdirSync(oldData, { recursive: true })
      fs.writeFileSync(path.join(oldData, "opencode.db"), "database")
      fs.mkdirSync(oldState, { recursive: true })
      fs.writeFileSync(
        path.join(oldState, "service.json"),
        JSON.stringify({ url: `http://127.0.0.1:${server.port}`, pid: process.pid, password: "secret" }),
      )
      await start(home, beanRoots(home))
      expect(fs.existsSync(path.join(bean, "data", "opencode.db"))).toBe(false)
      expect(fs.existsSync(path.join(home, ".blackbean-locks", "blackbean-data.imported"))).toBe(false)
      // The old service is gone, so the next start imports what it was still writing.
      await server.stop(true)
      await start(home, beanRoots(home))
      expect(fs.readFileSync(path.join(bean, "data", "opencode.db"), "utf8")).toBe("database")
    } finally {
      await server.stop(true)
      fs.rmSync(home, { recursive: true, force: true })
    }
  })

  test("the state import leaves live locks behind", async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "blackbean-state-locks-"))
    const bean = path.join(home, ".blackbean")
    const oldState = path.join(home, ".local", "state", "opencode")
    try {
      fs.mkdirSync(path.join(oldState, "locks", "session.lock"), { recursive: true })
      fs.writeFileSync(path.join(oldState, "locks", "session.lock", "meta.json"), "{}")
      fs.writeFileSync(path.join(oldState, "service.json"), "{}")
      await start(home, beanRoots(home))
      expect(fs.readFileSync(path.join(bean, "state", "service.json"), "utf8")).toBe("{}")
      expect(fs.existsSync(path.join(bean, "state", "locks"))).toBe(false)
    } finally {
      fs.rmSync(home, { recursive: true, force: true })
    }
  })
})

function beanRoots(home: string) {
  const bean = path.join(home, ".blackbean")
  return {
    config: bean,
    data: path.join(bean, "data"),
    cache: path.join(bean, "cache"),
    state: path.join(bean, "state"),
    log: path.join(bean, "data", "log"),
    bin: path.join(bean, "cache", "bin"),
    repos: path.join(bean, "data", "repos"),
    tmp: path.join(home, "tmp"),
  }
}

function start(home: string, roots: Partial<Parameters<typeof Global.layerWith>[0]>) {
  return Effect.runPromise(
    Effect.scoped(
      Layer.build(
        Global.layerWith({
          home,
          data: home,
          cache: home,
          state: home,
          log: home,
          bin: home,
          repos: home,
          tmp: home,
          ...roots,
        }),
      ),
    ),
  )
}
