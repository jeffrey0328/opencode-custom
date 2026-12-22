import { $ } from "bun"
import { mkdir, mkdtemp, open, rm } from "node:fs/promises"
import { basename, join } from "node:path"
import desktop from "../package.json"
import { buildRelease } from "./release-build"
import { parseChecksums, shellQuote, stagingPath, swapScript, treeProblems } from "./relay-web-copy"

// Publishes one release to the self-hosted update site (latest package only) and to GitHub releases
// (every version kept), and proves both sides before cleaning the staging directory. A run that finds
// the site ahead of GitHub repairs the missing release from the site instead of building a new version.
// Machine-local endpoints live in script/local.md; see local.example.md.
const config = await readConfig()

const repo = "jeffrey0328/opencode-custom"

if (!process.env.LOCALAPPDATA) throw new Error("Local desktop updates require a Windows x64 user profile.")

const lockDirectory = join(process.env.LOCALAPPDATA, "ai.opencode.desktop", "local-updates")

await mkdir(lockDirectory, { recursive: true })

const lockPath = join(lockDirectory, ".publish.lock")

const lock = await open(lockPath, "wx")

try {
  const siteManifest = await fetchManifest(config.feed)
  const siteVersion = versionOf(siteManifest)
  const repaired = await repairIfNeeded(config, siteVersion, siteManifest)

  if (!repaired) {
    requireNewer(siteVersion)

    const release = await buildRelease({ feed: config.feed })
    let verified = false

    try {
      const ssh = ["-i", config.key, "-o", "BatchMode=yes"]

      // The immutable installer lands first; the manifest moves into place only after it is complete.
      await $`scp ${ssh} ${release.installer} ${`${config.host}:${config.dir}/${release.installerName}`}`
      await $`scp ${ssh} ${release.manifest} ${`${config.host}:${config.dir}/latest.yml.tmp`}`
      await $`ssh ${ssh} ${config.host} ${`mv -f ${config.dir}/latest.yml.tmp ${config.dir}/latest.yml`}`

      // The site keeps only the newest package; GitHub releases below keep the history.
      await $`ssh ${ssh} ${config.host} ${`find ${config.dir} -maxdepth 1 -name 'opencode-*.exe' ! -name ${release.installerName} -delete`}`

      // The relay web bundle (archive + version manifest) lands under web/, latest only, and the
      // relay's nginx static copy is replaced in place as the offline fallback.
      await publishWebBundle(config, release.web)

      await $`gh release create ${`v${release.version}`} ${release.installer} --repo ${repo} --title ${`v${release.version}`} --notes ${await releaseNotes(release.version)}`

      const published = await fetchManifest(config.feed)

      if (!published?.includes(`version: ${release.version}\n`)) {
        throw new Error("The site manifest does not match the published release.")
      }

      const assets = await githubAssets(release.version)
      const missing = [release.installerName].filter((name) => !assets.includes(name))

      if (missing.length > 0) throw new Error(`GitHub release v${release.version} lacks assets: ${missing.join(", ")}`)

      verified = true
      console.log(`Published ${release.version} to ${config.feed} and GitHub releases; both read back`)
    } finally {
      if (verified) await rm(release.output, { recursive: true, force: true })
      else console.log(`Publish incomplete; staging kept for repair: ${release.output}`)
    }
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
    throw new Error(
      "script/local.md must define UPDATE_SITE_HOST, UPDATE_SITE_KEY, UPDATE_SITE_DIR and UPDATE_SITE_FEED.",
    )
  }

  const url = new URL(feed)

  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash)
    throw new Error("The packaged update feed must be an HTTPS directory without credentials, query or fragment.")

  // The relay's nginx static fallback lives on the update-site host unless RELAY_* overrides point elsewhere.
  const relayHost = entries.RELAY_SSH_HOST ?? host
  const relayKey = entries.RELAY_SSH_KEY ?? key
  const relayWww = entries.RELAY_WWW_DIR

  return {
    host,
    key,
    dir,
    feed: url.href.endsWith("/") ? url.href : `${url.href}/`,
    relayHost,
    relayKey,
    relayWww,
  }
}

// Uploads the web bundle archive and its version manifest (latest only), then replaces the relay's nginx
// static copy: upload to a directory the ssh user owns, swap it in as root, and read the served files back.
async function publishWebBundle(
  config: Awaited<ReturnType<typeof readConfig>>,
  web: { bundle: string; manifest: string; static: string },
) {
  const ssh = ["-i", config.key, "-o", "BatchMode=yes"]

  await $`ssh ${ssh} ${config.host} ${`mkdir -p ${config.dir}/web`}`
  await $`scp ${ssh} ${web.bundle} ${`${config.host}:${config.dir}/web/${basename(web.bundle)}`}`
  await $`scp ${ssh} ${web.manifest} ${`${config.host}:${config.dir}/web/web.json.tmp`}`
  await $`ssh ${ssh} ${config.host} ${`mv -f ${config.dir}/web/web.json.tmp ${config.dir}/web/web.json`}`
  await $`ssh ${ssh} ${config.host} ${`find ${config.dir}/web -maxdepth 1 -name 'web-*.bin' ! -name ${basename(web.bundle)} -delete`}`

  if (!config.relayWww) {
    console.log("RELAY_WWW_DIR is unset; the relay nginx static copy was not replaced.")

    return
  }

  const relay = ["-i", config.relayKey, "-o", "BatchMode=yes"]
  const target = config.relayWww

  // The ssh user writes only its own staging directory; the target lives under a root-owned tree, so the swap runs as root.
  const staging = stagingPath(
    await $`ssh ${relay} ${config.relayHost} ${'mktemp -d "$HOME/oc-relay-web.XXXXXX"'}`.text(),
  )

  const upload = `${staging}/www`

  try {
    // `www` does not exist yet, so scp creates it with the bundle's files directly inside, not one level deeper.
    await $`scp ${relay} -r ${web.static} ${`${config.relayHost}:${upload}`}`

    await $`ssh ${relay} ${config.relayHost} ${`sudo -n sh -c ${shellQuote(swapScript({ source: upload, target }))}`}`

    const served = parseChecksums(
      await $`ssh ${relay} ${config.relayHost} ${`cd ${shellQuote(target)} && find . -type f | LC_ALL=C sort | xargs -r sha256sum`}`.text(),
    )

    const problems = treeProblems(await hashTree(web.static), served)

    if (problems.length > 0)
      throw new Error(`The relay's static copy at ${target} does not match the upload: ${problems.join(", ")}`)
  } finally {
    await $`ssh ${relay} ${config.relayHost} ${`rm -rf ${shellQuote(staging)}`}`
  }

  console.log(`Relay static copy at ${target} replaced and read back from the relay host`)
}

// Relative path (forward slashes) -> sha256 of every file under the bundle's static root.
async function hashTree(root: string) {
  const paths = await Array.fromAsync(new Bun.Glob("**/*").scan({ cwd: root, onlyFiles: true, dot: true }))

  return new Map(
    await Promise.all(
      paths.map(async (path) => {
        const hash = new Bun.CryptoHasher("sha256").update(await Bun.file(join(root, path)).bytes()).digest("hex")

        return [path.replaceAll("\\", "/"), hash] as const
      }),
    ),
  )
}

async function releaseNotes(version: string) {
  const file = process.env.RELEASE_NOTES_FILE

  return file ? (await Bun.file(file).text()).trim() : `Local release ${version}`
}

async function fetchManifest(feed: string) {
  const response = await fetch(`${feed}latest.yml`).catch(() => undefined)

  return response?.ok ? await response.text() : undefined
}

function versionOf(manifest: string | undefined) {
  return /^version: (\d+\.\d+\.\d+(?:-local\.\d+)?)\s*$/m.exec(manifest ?? "")?.[1]
}

// The package version is the release version, so a ship must have moved it past what the site serves.
function requireNewer(siteVersion: string | undefined) {
  if (siteVersion && Bun.semver.order(desktop.version, siteVersion) <= 0) {
    throw new Error(
      `The site serves ${siteVersion} and packages/desktop/package.json is ${desktop.version}. Bump the version first.`,
    )
  }
}

async function githubHas(version: string) {
  return (await $`gh release view ${`v${version}`} --repo ${repo}`.nothrow().quiet()).exitCode === 0
}

async function githubAssets(version: string) {
  const names = await $`gh release view ${`v${version}`} --repo ${repo} --json assets --jq ${".assets[].name"}`.text()

  return names
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
}

async function repairIfNeeded(config: { feed: string }, version: string | undefined, manifest: string | undefined) {
  if (!version || !manifest || (await githubHas(version))) return false

  await repairFromSite(config, version, manifest)
  console.log(`Repaired GitHub release v${version} from ${config.feed}`)

  return true
}

// The site already holds a version GitHub never received: rebuild nothing, upload what the site serves.
async function repairFromSite(config: { feed: string }, version: string, manifest: string) {
  const installerName = /^path: (.+)$/m.exec(manifest)?.[1]

  if (!installerName) throw new Error("The site manifest names no installer to repair from.")

  const scratch = await mkdtemp(join(import.meta.dir, ".repair-tmp-"))

  try {
    const installer = join(scratch, installerName)
    const response = await fetch(`${config.feed}${installerName}`)

    if (!response.ok) throw new Error(`The site does not serve ${installerName} for the repair.`)

    await Bun.write(installer, await response.arrayBuffer())

    await $`gh release create ${`v${version}`} ${installer} --repo ${repo} --title ${`v${version}`} --notes ${await releaseNotes(version)}`

    const assets = await githubAssets(version)
    const missing = [installerName].filter((name) => !assets.includes(name))

    if (missing.length > 0)
      throw new Error(`Repaired GitHub release v${version} still lacks assets: ${missing.join(", ")}`)
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
}
