import { $ } from "bun"
import { copyFile, mkdir, mkdtemp, open, rename, rm } from "node:fs/promises"
import { join, resolve } from "node:path"
import desktop from "../package.json"

if (process.platform !== "win32" || process.arch !== "x64" || !process.env.LOCALAPPDATA) {
  throw new Error("Local desktop updates require a Windows x64 user profile.")
}

const directory = join(process.env.LOCALAPPDATA, "ai.opencode.desktop", "local-updates")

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

    const env = {
      ...process.env,
      TEMP: output,
      TMP: output,
      OPENCODE_CHANNEL: "prod",
      OPENCODE_TARGET: "windows-x64",
      OPENCODE_VERSION: version,
      CSC_IDENTITY_AUTO_DISCOVERY: "false",
    }

    await $`bun run build`.cwd(cwd).env(env)
    await $`bunx electron-builder --win nsis --x64 --publish never --config electron-builder.config.ts ${
      `-c.directories.output=${output}`
    } ${`-c.artifactName=${installer}`} -c.detectUpdateChannel=false`.cwd(cwd).env(env)

    const metadata = await Bun.file(join(output, name)).text()

    if (!metadata.includes(`version: ${version}\n`) || !metadata.includes(`path: ${installer}\n`)) {
      throw new Error("The generated update manifest does not match the local installer.")
    }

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
