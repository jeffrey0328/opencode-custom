import { $ } from "bun"
import { spawn, spawnSync, type ChildProcess } from "node:child_process"
import { mkdir, mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { Service } from "@opencode/client/service"
import { Schema } from "effect"
import { parseCliVersion } from "../src/main/service/cli-version"
import desktop from "../package.json"

// Builds and packs one local-channel release, then smoke-tests the unpacked app in an isolated home.
// Callers own the publish lock and remove `output` once published. A feature release passes no stamp and is versioned
// exactly as packages/desktop/package.json (digits only). A dev iteration passes its feed's previous stamp and gets
// `<major>.<minor>.<patch + 1>-local.<stamp>`, so repeated builds of one commit still update.
export async function buildRelease(source: { feed: string } | { previousBuild: number }) {
  if (process.platform !== "win32" || process.arch !== "x64" || !process.env.LOCALAPPDATA) {
    throw new Error("Local desktop updates require a Windows x64 user profile.")
  }

  const base = /^(\d+\.\d+)\.(\d+)$/.exec(desktop.version)

  if (!base) throw new Error(`Cannot version a release from ${desktop.version}; it must be digits only, like 2.4.5.`)

  const cwd = resolve(import.meta.dir, "..")
  const output = await mkdtemp(join(cwd, ".publish-tmp-"))
  const name = "latest.yml"
  const previousBuild = "previousBuild" in source ? source.previousBuild : undefined

  try {
    const version =
      previousBuild === undefined
        ? desktop.version
        : `${base[1]}.${Number(base[2]) + 1}-local.${Math.max(Date.now(), previousBuild + 1)}`

    const installer = previousBuild === undefined ? `opencode-${version}.exe` : `opencode-local-${version}.exe`
    const cliDist = join(output, "cli")

    // Desktop always waits on service.json. A prod-channel CLI writes service-prod.json instead,
    // so the window stays on the loading screen. latest keeps the installed app id and that file.
    const env = {
      ...process.env,
      TEMP: output,
      TMP: output,
      OPENCODE_CHANNEL: "latest",
      OPENCODE_DESKTOP_CLI_DIST: cliDist,
      OPENCODE_TARGET: "windows-x64",
      OPENCODE_VERSION: version,
      OPENCODE_DESKTOP_UPDATE_FEED: "feed" in source ? source.feed : "",
      CSC_IDENTITY_AUTO_DISCOVERY: "false",
    }

    await $`bun run build ${`--outdir=${cliDist}`}`
      .cwd(resolve(cwd, "../cli"))
      .env({ ...env, OPENCODE_TARGET: `${env.OPENCODE_TARGET}-baseline` })
    const web = await buildWebBundle(version, output, env)
    await $`bun run build`.cwd(cwd).env(env)

    const bundledVersion = (await Bun.file(join(cwd, "resources", "opencode-cli.version")).text()).trim()

    if (bundledVersion !== version) throw new Error(`Expected CLI ${version}, bundled ${bundledVersion}`)

    await $`bunx electron-builder --win nsis --x64 --publish never --config electron-builder.config.ts ${`-c.directories.output=${output}`} ${`-c.artifactName=${installer}`} -c.detectUpdateChannel=false`
      .cwd(cwd)
      .env(env)

    const metadata = await Bun.file(join(output, name)).text()

    if (!metadata.includes(`version: ${version}\n`) || !metadata.includes(`path: ${installer}\n`)) {
      throw new Error("The generated update manifest does not match the local installer.")
    }

    const unpacked = join(output, "win-unpacked")

    if ("feed" in source) {
      const config = Schema.Struct({ provider: Schema.Literal("generic"), url: Schema.Literal(source.feed) })

      Schema.decodeUnknownSync(config)(Bun.YAML.parse(await Bun.file(join(unpacked, "resources", "app-update.yml")).text()))

      console.log("Verified the packaged updater uses the self-hosted feed")
    }

    await assertUnpackedOpens(unpacked, version)

    return {
      version,
      output,
      installerName: installer,
      installer: join(output, installer),
      manifest: join(output, name),
      web,
    }
  } catch (error) {
    await rm(output, { recursive: true, force: true })
    throw error
  }
}

// Builds the relay phone web bundle (archive + version manifest + static copy) into `<output>/web`
// and returns their paths, verified against the release version.
const webOutput = Schema.fromJsonString(
  Schema.Struct({ bundle: Schema.String, manifest: Schema.String, static: Schema.String }),
)

const webManifest = Schema.fromJsonString(
  Schema.Struct({ version: Schema.String, bundle: Schema.String, sha256: Schema.String }),
)

async function buildWebBundle(version: string, output: string, env: Record<string, string | undefined>) {
  const dir = join(output, "web")

  const printed = await $`bun run script/build-relay.ts ${`--outdir=${dir}`}`
    .cwd(resolve(import.meta.dir, "../../cli"))
    .env(env)
    .text()

  const web = Schema.decodeUnknownSync(webOutput)(printed)
  const manifest = Schema.decodeUnknownSync(webManifest)(await Bun.file(web.manifest).text())

  if (manifest.version !== version)
    throw new Error(`Web bundle manifest version ${manifest.version} does not match ${version}`)

  return web
}

async function assertUnpackedOpens(unpacked: string, version: string) {
  const exe = join(unpacked, "OpenCode.exe")
  const cli = join(unpacked, "resources", "opencode-cli.exe")
  const stamped = (await Bun.file(join(unpacked, "resources", "opencode-cli.version")).text()).trim()

  if (stamped !== version) throw new Error(`Unpacked CLI stamp ${stamped} does not match ${version}`)

  // Config discovery walks every parent of the launch directory, so a fresh home inside this checkout would still
  // read its `.opencode`, `.claude`, `.agents` or `opencode.json`. Launch from a fresh directory outside it and turn
  // project discovery off, so only the blank global directories below are visible.
  const scratch = await mkdtemp(join(tmpdir(), "opencode-selfcheck-"))

  // Packaged launches with OPENCODE_DESKTOP_TEST_ROOT put XDG state at <root>/state.
  const registration = join(scratch, "state", "opencode", "service.json")
  const settings = join(scratch, "desktop", "opencode.settings")

  // Inherited OPENCODE_*, ELECTRON_* and XDG_* values could point at the installed app, its service, or a real
  // profile, and a differently cased duplicate of a path below would override it. Keep every path the app and its
  // background service can reach inside the scratch directory.
  const env = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        ([key]) => !/^(HOME|USERPROFILE|APPDATA|LOCALAPPDATA|PROGRAMDATA|TEMP|TMP|OPENCODE_|ELECTRON_|XDG_)/i.test(key),
      ),
    ),
    HOME: scratch,
    USERPROFILE: scratch,
    APPDATA: join(scratch, "roaming"),
    LOCALAPPDATA: join(scratch, "local"),
    ProgramData: join(scratch, "programdata"),
    TEMP: join(scratch, "temp"),
    TMP: join(scratch, "temp"),
    XDG_STATE_HOME: join(scratch, "state"),
    XDG_DATA_HOME: join(scratch, "data"),
    XDG_CONFIG_HOME: join(scratch, "config"),
    XDG_CACHE_HOME: join(scratch, "cache"),
    OPENCODE_DESKTOP_TEST_ROOT: scratch,
    OPENCODE_DISABLE_PROJECT_CONFIG: "1",
  }

  await mkdir(join(scratch, "desktop"), { recursive: true })
  await mkdir(join(scratch, "temp"), { recursive: true })
  await Bun.write(settings, JSON.stringify({ firstLaunchOnboardingComplete: true }))

  const printed = parseCliVersion((await $`${cli} --version`.cwd(scratch).env(env).text()).trim())

  if (printed !== version) throw new Error(`Unpacked CLI --version was ${printed}, expected ${version}`)

  const child = spawn(exe, [], {
    cwd: scratch,
    env,
    stdio: ["ignore", "inherit", "inherit"],
    windowsHide: true,
  })

  if (!child.pid) throw new Error("The unpacked app did not start")

  try {
    await waitForService(child, registration, version)
  } finally {
    if (child.exitCode === null) spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" })
  }

  // The killed service can hold its staged executable for a moment. Cleanup must not turn a passed self-check into
  // a failed release, and a leftover directory in the OS temp is harmless.
  await rm(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch((error) =>
    console.warn(`Could not remove the self-check directory ${scratch}`, error),
  )
}

async function waitForService(child: ChildProcess, registration: string, version: string) {
  const deadline = Date.now() + 90_000

  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`The unpacked app exited with ${child.exitCode}`)

    if (await Service.discover({ file: registration, version })) {
      console.log(`Unpacked app started its isolated background service (${version})`)

      return
    }

    await Bun.sleep(200)
  }

  // A failed launch keeps the directory: its service log explains why the app never became ready.
  throw new Error(`The unpacked app did not reach ${registration} in 90s`)
}
