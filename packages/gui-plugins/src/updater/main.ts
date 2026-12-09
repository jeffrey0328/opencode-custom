import { existsSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { app, dialog } from "electron"
import { Effect, Exit, Schema, Scope } from "effect"
import { builtinMainContext } from "@opencode/plugin/gui/builtin"
import { MenubarItem, type Plugin } from "@opencode/plugin/gui/main"
import { Updater } from "@opencode/plugin/gui/updater"
import { UpdaterPreferences } from "./contract"
import { localUpdateVersion, parseRemoteFeed } from "./local-feed"
import { logContext } from "./log"
import { make } from "./machine"

const setup: Plugin.MainSetup = async (ctx) => {
  const builtin = builtinMainContext(ctx)
  const build = ctx.app
  const lifecycle = builtin.lifecycle
  const local = process.platform === "win32" && localUpdateVersion.test(build.version)

  // Unpacked smoke tests and packages without an update manifest never check for updates.
  const enabled =
    !process.env.OPENCODE_DESKTOP_TEST_ROOT && build.packaged && existsSync(join(process.resourcesPath, "app-update.yml"))

  const updateDirectory = join(process.env.LOCALAPPDATA ?? app.getPath("appData"), "ai.opencode.desktop")
  const feedFile = join(updateDirectory, "update-feed-url")
  const tokenFile = join(updateDirectory, "update-github-token")

  // A self-hosted static feed wins over the GitHub releases and the local directory.
  const remoteFeed =
    local && enabled && existsSync(feedFile) ? parseRemoteFeed(await readFile(feedFile, "utf8")) : undefined

  const githubToken =
    local && enabled && !remoteFeed && existsSync(tokenFile) ? (await readFile(tokenFile, "utf8")).trim() : undefined

  if (ctx.signal.aborted) return

  const localFeed = local && !remoteFeed && !githubToken
    ? {
        directory: join(updateDirectory, "local-updates"),
        signal: ctx.signal,
      }
    : undefined

  // Holds no resources, so it needs no cleanup.
  const context = logContext(ctx.log.write)
  const runPromise = Effect.runPromiseWith(context)
  const runFork = Effect.runForkWith(context)

  if (build.packaged && !enabled) runFork(Effect.logInfo("auto updater disabled, app-update.yml is missing"))

  // The update main staged for the next start; stored before in the updater's settings file.
  const ready = builtin.storage.store(local ? "localReady" : "ready", {
    schema: Schema.NullOr(Schema.Struct({ version: Schema.String })),
    initial: null,
    from: local ? undefined : { settings: "ready", file: "opencode.updater" },
  })

  // Opt-in preference: install a downloaded update automatically when the app quits.
  const installOnQuit = ctx.storage.store(local ? "localInstallOnQuit" : "installOnQuit", {
    schema: Schema.Boolean,
    initial: false,
  })

  const publishPreferences = { changed: () => {} }

  // electron-updater loads only in packaged builds with a feed, after the first window is up.
  const platform = enabled
    ? await import("./platform").then((module) =>
        runPromise(
          module.make(build.channel, {
            installOnQuit: !local && installOnQuit.value,
            onQuitPendingChanged: () => publishPreferences.changed(),
            localFeed,
            remoteFeed,
            githubToken,
          }),
        ),
      )
    : undefined

  if (ctx.signal.aborted) return
  const scope = Scope.makeUnsafe()
  ctx.onCleanup(() => runPromise(Scope.close(scope, Exit.void)))
  const publish = { changed: () => {} }

  const preferences = ctx.provide(UpdaterPreferences, {
    state: () => ({
      installOnQuit: !local && installOnQuit.value,
      pendingQuitInstall: platform?.isPendingQuitInstall() ?? false,
    }),
    setInstallOnQuit: (value) => {
      if (local) return

      installOnQuit.set(value)
      platform?.setInstallOnQuit(value)
      preferences.changed()
    },
  })

  publishPreferences.changed = () => preferences.changed()

  const updater = await runPromise(
    make({
      currentVersion: build.version,
      platform,
      checkIntervalMs: localFeed || remoteFeed ? 15_000 : undefined,
      // The updater stays active through the handoff, so a failed install returns to a state the user can retry.
      restart: (handoff) =>
        Effect.tryPromise({
          try: () => lifecycle.restart(() => runPromise(handoff)),
          catch: (error) => error,
        }),
      persistence: {
        get: Effect.sync(() => ready.value ?? undefined),
        set: (value) => Effect.sync(() => ready.set(value)),
        clear: Effect.sync(() => ready.set(null)),
      },
      changed: () => publish.changed(),
    }).pipe(Scope.provide(scope)),
  )

  const provider = ctx.provide(Updater, {
    state: () => updater.state(),
    check: () => runPromise(updater.check),
    install: () => runPromise(updater.install),
  })

  let promptedVersion: string | undefined
  let prompt: ReturnType<typeof dialog.showMessageBox> | undefined

  const showReady = (version: string) =>
    Effect.gen(function* () {
      if (prompt || ctx.signal.aborted) return

      const pending = dialog.showMessageBox({
        type: "info",
        message: ctx.t("dialog.ready.message", { version }),
        title: ctx.t("dialog.ready.title"),
        buttons: [ctx.t(local ? "action.installRestart" : "dialog.restart"), ctx.t("dialog.later")],
        defaultId: 0,
        cancelId: 1,
        signal: ctx.signal,
      })

      prompt = pending

      const response = yield* promise(() =>
        pending.finally(() => {
          prompt = undefined
        }),
      )

      // A failed install returns the updater to ready, so the user can retry from the menu.
      if (response.response === 0 && !ctx.signal.aborted)
        yield* updater.install.pipe(
          Effect.catch((error) => Effect.logWarning("update install failed", { message: error.message })),
        )
    })

  const announceLocalUpdate = () => {
    const state = updater.state()

    if (!local || state.status !== "ready" || promptedVersion === state.version) return

    promptedVersion = state.version
    runFork(showReady(state.version))
  }

  publish.changed = () => {
    provider.changed()
    announceLocalUpdate()
  }

  announceLocalUpdate()

  const show = Effect.gen(function* () {
    const state = yield* updater.check

    if (state.status === "error") {
      yield* promise(() =>
        dialog.showMessageBox({
          type: "error",
          message: ctx.t("dialog.checkFailed.message"),
          title: ctx.t("dialog.checkFailed.title"),
        }),
      )

      return
    }

    if (state.status === "up-to-date") {
      yield* promise(() =>
        dialog.showMessageBox({
          type: "info",
          message: ctx.t("dialog.upToDate.message"),
          title: ctx.t("dialog.upToDate.title"),
        }),
      )

      return
    }

    if (state.status !== "ready") return

    yield* showReady(state.version)
  })

  ctx.add(
    MenubarItem,
    (): MenubarItem => ({
      menu: "app",
      id: "check",
      label: ctx.t("menu.check"),
      after: "about",
      enabled: () => enabled,
      run(window) {
        // Beta builds check in the focused window, which reports the result in-app.
        if (build.channel !== "beta") return void runFork(show)

        if (window) provider.emit("check", null, window.id)
      },
    }),
  )
}

function promise<A>(evaluate: () => Promise<A>) {
  return Effect.tryPromise(evaluate).pipe(Effect.orDie)
}

export default setup
