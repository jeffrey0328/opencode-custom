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
      const custom = path.join(home, "other")
      await start(custom)
      expect(fs.readdirSync(custom)).toEqual([])
      expect(fs.existsSync(config)).toBe(false)
      await Promise.all([start(config), start(config)])
      expect(fs.readFileSync(path.join(config, skill), "utf8")).toBe("example")
      expect(fs.readFileSync(path.join(config, "opencode.jsonc"), "utf8")).toBe("// original\n{}")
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
      fs.mkdirSync(oldState, { recursive: true })
      fs.writeFileSync(path.join(oldState, "service.json"), "{}")
      await start()
      expect(fs.readFileSync(path.join(bean, "data", "opencode.db"), "utf8")).toBe("database")
      expect(fs.readFileSync(path.join(bean, "data", "log", "a.log"), "utf8")).toBe("log")
      expect(fs.readFileSync(path.join(bean, "state", "service.json"), "utf8")).toBe("{}")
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
})
