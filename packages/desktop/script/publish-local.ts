import { $ } from "bun"
import { spawn, spawnSync } from "node:child_process"
import { copyFile, mkdir, mkdtemp, open, rename, rm } from "node:fs/promises"
import { join, resolve } from "node:path"
import { Service } from "@opencode/client/service"
import { parseCliVersion } from "../src/main/service/cli-version"
import desktop from "../package.json"

if (process.platform !== "win32" || process.arch !== "x64" || !process.env.LOCALAPPDATA) {
  throw new Error("Local desktop updates require a Windows x64 user profile.")
}

const directory = process.env.OPENCODE_LOCAL_UPDATE_DIR
  ? resolve(process.env.OPENCODE_LOCAL_UPDATE_DIR)
  : join(process.env.LOCALAPPDATA, "ai.opencode.desktop", "local-updates")

await mkdir(directory, { recursive: true })

const lockPath = join(directory, ".publish.lock")

const lock = await open(lockPath, "wx")

try {
  const base = /^(\d+\.\d+)\.(\d+)/.exec(desktop.version)

  if (!base) throw new Error(`Cannot version a local release from ${desktop.version}`)

  const cwd = resolve(import.meta.dir, "..")
  const output = await mkdtemp(join(cwd, ".publish-tmp-"))
  const name = "latest.yml"
  const manifest = join(directory, name)

  try {
    const previous = Bun.file(manifest)

    const previousBuild = (await previous.exists())
      ? Number(/^version: \d+\.\d+\.\d+-local\.(\d+)\s*$/m.exec(await previous.text())?.[1] ?? 0)
      : 0

    const version = `${base[1]}.${Number(base[2]) + 1}-local.${Math.max(Date.now(), previousBuild + 1)}`
    const installer = `opencode-local-${version}.exe`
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
      CSC_IDENTITY_AUTO_DISCOVERY: "false",
    }

    await $`bun run build ${`--outdir=${cliDist}`}`
      .cwd(resolve(cwd, "../cli"))
      .env({ ...env, OPENCODE_TARGET: `${env.OPENCODE_TARGET}-baseline` })
    await $`bun run build`.cwd(cwd).env(env)

    const bundledVersion = (await Bun.file(join(cwd, "resources", "opencode-cli.version")).text()).trim()

    if (bundledVersion !== version) throw new Error(`Expected CLI ${version}, bundled ${bundledVersion}`)

    await $`bunx electron-builder --win nsis --x64 --publish never --config electron-builder.config.ts ${
      `-c.directories.output=${output}`
    } ${`-c.artifactName=${installer}`} -c.detectUpdateChannel=false`.cwd(cwd).env(env)

    const metadata = await Bun.file(join(output, name)).text()

    if (!metadata.includes(`version: ${version}\n`) || !metadata.includes(`path: ${installer}\n`)) {
      throw new Error("The generated update manifest does not match the local installer.")
    }

    await assertUnpackedOpens(join(output, "win-unpacked"), version, join(output, "smoke"))

    // Publish the immutable installer first. The updater only sees the new version after the manifest moves.
    // The build lives on the project drive; copy onto the feed drive, then move the manifest into place.
    await copyFile(join(output, installer), join(directory, installer))
    await copyFile(join(output, name), join(directory, `${name}.tmp`))
    await rename(join(directory, `${name}.tmp`), manifest)
    console.log(`Published ${version}: ${join(directory, installer)}`)
  } finally {
    await rm(output, { recursive: true, force: true })
  }
} finally {
  await lock.close()
  await rm(lockPath)
}

async function assertUnpackedOpens(unpacked: string, version: string, scratch: string) {
  const exe = join(unpacked, "OpenCode.exe")
  const cli = join(unpacked, "resources", "opencode-cli.exe")
  const stamped = (await Bun.file(join(unpacked, "resources", "opencode-cli.version")).text()).trim()

  if (stamped !== version) throw new Error(`Unpacked CLI stamp ${stamped} does not match ${version}`)

  // Packaged launches with OPENCODE_DESKTOP_TEST_ROOT put XDG state at <root>/state.
  const registration = join(scratch, "state", "opencode", "service.json")
  const settings = join(scratch, "desktop", "opencode.settings")

  const env = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(([key]) => !/^(OPENCODE_|ELECTRON_|XDG_)/i.test(key)),
    ),
    HOME: scratch,
    USERPROFILE: scratch,
    APPDATA: join(scratch, "roaming"),
    LOCALAPPDATA: join(scratch, "local"),
    XDG_STATE_HOME: join(scratch, "state"),
    XDG_DATA_HOME: join(scratch, "data"),
    XDG_CONFIG_HOME: join(scratch, "config"),
    XDG_CACHE_HOME: join(scratch, "cache"),
    OPENCODE_DESKTOP_TEST_ROOT: scratch,
  }

  await mkdir(join(scratch, "desktop"), { recursive: true })
  await Bun.write(settings, JSON.stringify({ firstLaunchOnboardingComplete: true }))

  const printed = parseCliVersion((await $`${cli} --version`.env(env).text()).trim())

  if (printed !== version) throw new Error(`Unpacked CLI --version was ${printed}, expected ${version}`)

  const child = spawn(exe, [], {
    env,
    stdio: ["ignore", "inherit", "inherit"],
    windowsHide: true,
  })

  if (!child.pid) throw new Error("The unpacked app did not start")

  try {
    const deadline = Date.now() + 90_000

    while (Date.now() < deadline) {
      if (child.exitCode !== null) throw new Error(`The unpacked app exited with ${child.exitCode}`)

      if (await Service.discover({ file: registration, version })) {
        console.log(`Unpacked app started its isolated background service (${version})`)

        return
      }

      await Bun.sleep(200)
    }

    throw new Error(`The unpacked app did not reach ${registration} in 90s`)
  } finally {
    if (child.exitCode === null) spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" })
  }
}
