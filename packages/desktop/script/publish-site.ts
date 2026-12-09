import { $ } from "bun"
import { mkdir, open, rm } from "node:fs/promises"
import { join } from "node:path"
import { buildRelease } from "./release-build"

// Publishes one release to the self-hosted update site (latest package only) and to GitHub releases
// (every version kept). Machine-local endpoints live in script/local.md; see local.example.md.
const config = await readConfig()

if (!process.env.LOCALAPPDATA) throw new Error("Local desktop updates require a Windows x64 user profile.")

const lockDirectory = join(process.env.LOCALAPPDATA, "ai.opencode.desktop", "local-updates")

await mkdir(lockDirectory, { recursive: true })

const lockPath = join(lockDirectory, ".publish.lock")

const lock = await open(lockPath, "wx")

try {
  const release = await buildRelease(await sitePreviousBuild(config.feed))

  try {
    const ssh = ["-i", config.key, "-o", "BatchMode=yes"]

    // The immutable installer lands first; the manifest moves into place only after it is complete.
    await $`scp ${ssh} ${release.installer} ${`${config.host}:${config.dir}/${release.installerName}`}`
    await $`scp ${ssh} ${release.manifest} ${`${config.host}:${config.dir}/latest.yml.tmp`}`
    await $`ssh ${ssh} ${config.host} ${`mv -f ${config.dir}/latest.yml.tmp ${config.dir}/latest.yml`}`

    // The site keeps only the newest package; GitHub releases below keep the history.
    await $`ssh ${ssh} ${config.host} ${`find ${config.dir} -maxdepth 1 -name 'opencode-local-*.exe' ! -name ${release.installerName} -delete`}`

    await $`gh release create ${`v${release.version}`} ${release.installer} ${release.manifest} --repo jeffrey0328/opencode-custom --title ${`v${release.version}`} --notes ${`Local release ${release.version}`}`

    const published = await (await fetch(`${config.feed}latest.yml`)).text()

    if (!published.includes(`version: ${release.version}\n`)) {
      throw new Error("The site manifest does not match the published release.")
    }

    console.log(`Published ${release.version} to ${config.feed} and GitHub releases`)
  } finally {
    await rm(release.output, { recursive: true, force: true })
  }
} finally {
  await lock.close()
  await rm(lockPath)
}

async function readConfig() {
  const file = Bun.file(join(import.meta.dir, "local.md"))

  if (!(await file.exists())) {
    throw new Error("Missing script/local.md; copy script/local.example.md and fill in this machine's endpoints.")
  }

  const entries = Object.fromEntries(
    (await file.text())
      .split(/\r?\n/)
      .filter((line) => line.includes("=") && !line.trimStart().startsWith("#"))
      .map((line) => {

        const at = line.indexOf("=")

        return [line.slice(0, at).trim(), line.slice(at + 1).trim()]
      }),
  )

  const host = entries.UPDATE_SITE_HOST
  const key = entries.UPDATE_SITE_KEY
  const dir = entries.UPDATE_SITE_DIR
  const feed = entries.UPDATE_SITE_FEED

  if (!host || !key || !dir || !feed) {
    throw new Error("script/local.md must define UPDATE_SITE_HOST, UPDATE_SITE_KEY, UPDATE_SITE_DIR and UPDATE_SITE_FEED.")
  }

  return { host, key, dir, feed: feed.endsWith("/") ? feed : `${feed}/` }
}

async function sitePreviousBuild(feed: string) {
  const manifest = await fetch(`${feed}latest.yml`).catch(() => undefined)

  if (!manifest?.ok) return 0

  return Number(/^version: \d+\.\d+\.\d+-local\.(\d+)\s*$/m.exec(await manifest.text())?.[1] ?? 0)
}
