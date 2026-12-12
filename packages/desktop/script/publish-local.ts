import { copyFile, mkdir, open, rename, rm } from "node:fs/promises"
import { join, resolve } from "node:path"
import { buildRelease } from "./release-build"

if (!process.env.LOCALAPPDATA) throw new Error("Local desktop updates require a Windows x64 user profile.")

const directory = process.env.OPENCODE_LOCAL_UPDATE_DIR
  ? resolve(process.env.OPENCODE_LOCAL_UPDATE_DIR)
  : join(process.env.LOCALAPPDATA, "ai.opencode.desktop", "local-updates")

await mkdir(directory, { recursive: true })

const lockPath = join(directory, ".publish.lock")

const lock = await open(lockPath, "wx")

try {
  const manifest = join(directory, "latest.yml")
  const previous = Bun.file(manifest)

  const previousBuild = (await previous.exists())
    ? Number(/^version: \d+\.\d+\.\d+-local\.(\d+)\s*$/m.exec(await previous.text())?.[1] ?? 0)
    : 0

  const release = await buildRelease({ previousBuild })

  try {
    // Publish the immutable installer first. The updater only sees the new version after the manifest moves.
    await copyFile(release.installer, join(directory, release.installerName))
    await copyFile(release.manifest, join(directory, "latest.yml.tmp"))
    await rename(join(directory, "latest.yml.tmp"), manifest)
    console.log(`Published ${release.version}: ${join(directory, release.installerName)}`)
  } finally {
    await rm(release.output, { recursive: true, force: true })
  }
} finally {
  await lock.close()
  await rm(lockPath)
}
