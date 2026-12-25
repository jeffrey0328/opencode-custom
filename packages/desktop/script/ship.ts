import { $ } from "bun"
import { readdir, rm } from "node:fs/promises"
import { join, resolve } from "node:path"
import { Schema } from "effect"

// Ships the checked-out commit to the self-hosted update site (latest package only) and to GitHub releases (every
// version kept), reads both back, and leaves the checkout as it found it. Committing, merging and carrying the
// commit onto another branch stay manual. Machine-local endpoints live in script/local.md.
const desktop = join(import.meta.dir, "..")

const root = join(desktop, "..", "..")

const repo = "jeffrey0328/opencode-custom"

const notesFile = requireNotes()

await requireShippable()

const version = await publish()

await verify(version)

await cleanup()

console.log(`Shipped ${version} to the update site and GitHub releases. Update from the app; it is not restarted.`)

// Release notes are written by hand for each ship: `bun run ship --notes-file <path>`.
function requireNotes() {
  const at = process.argv.indexOf("--notes-file")
  const file = at === -1 ? undefined : process.argv[at + 1]

  if (!file) throw new Error("Pass the release notes: bun run ship --notes-file <path to a Markdown file>.")

  return resolve(file)
}

async function requireShippable() {
  if (!(await Bun.file(notesFile).text()).trim()) throw new Error(`The release notes file is empty: ${notesFile}`)

  const dirty = (await $`git status --porcelain`.cwd(root).text()).trim()

  if (dirty) throw new Error(`Commit or discard these changes before shipping:\n${dirty}`)

  const unpushed = await $`git rev-list --count @{upstream}..HEAD`.cwd(root).nothrow().quiet()

  if (unpushed.exitCode !== 0) throw new Error("The current branch has no upstream; push it before shipping.")

  if (Number(unpushed.text()) > 0) throw new Error("The current branch has commits that are not pushed; push them first.")
}

// Runs the site publisher and returns the version it reports. A failed publish keeps its staging for the repair run.
async function publish() {
  const child = Bun.spawn(["bun", "run", "script/publish-site.ts"], {
    cwd: desktop,
    env: { ...process.env, RELEASE_NOTES_FILE: notesFile },
    stdout: "pipe",
    stderr: "inherit",
  })

  const lines: string[] = []

  await child.stdout.pipeTo(
    new WritableStream({
      write(chunk) {
        const text = new TextDecoder().decode(chunk)

        lines.push(text)
        process.stdout.write(text)
      },
    }),
  )

  if ((await child.exited) !== 0) throw new Error("Publishing failed; nothing was cleaned up so it can be repaired.")

  const output = lines.join("")
  const version = /^Published (\S+) to /m.exec(output)?.[1]

  if (version) return version

  if (output.includes("Repaired GitHub release")) {
    throw new Error("The site was ahead of GitHub, so only GitHub was repaired. Run the shipping again to publish this commit.")
  }

  throw new Error("The publisher did not report a published version.")
}

async function verify(version: string) {
  const feed = await siteFeed()
  const installer = `opencode-${version}.exe`

  const manifest = await fetch(`${feed}latest.yml`)

  if (!manifest.ok || !(await manifest.text()).includes(`version: ${version}\n`)) {
    throw new Error(`The update site does not serve ${version} in latest.yml.`)
  }

  if (!(await fetch(`${feed}${installer}`, { method: "HEAD" })).ok) {
    throw new Error(`The update site does not serve ${installer}.`)
  }

  const web = Schema.decodeUnknownSync(
    Schema.fromJsonString(Schema.Struct({ version: Schema.String, bundle: Schema.String })),
  )(await (await fetch(`${feed}web/web.json`)).text())

  if (web.version !== version)
    throw new Error(`The update site web manifest reports ${web.version}, expected ${version}.`)

  if (!(await fetch(`${feed}web/${web.bundle}`, { method: "HEAD" })).ok) {
    throw new Error(`The update site does not serve ${web.bundle}.`)
  }

  const assets = (
    await $`gh release view ${`v${version}`} --repo ${repo} --json assets --jq ${".assets[].name"}`.text()
  )
    .split(/\r?\n/)
    .map((line) => line.trim())

  const missing = [installer].filter((name) => !assets.includes(name))

  if (missing.length > 0) throw new Error(`GitHub release v${version} lacks assets: ${missing.join(", ")}`)
}

async function siteFeed() {
  const text = await Bun.file(join(import.meta.dir, "local.md")).text()

  const line = text.split(/\r?\n/).find((item) => item.trimStart().startsWith("UPDATE_SITE_FEED="))

  const feed = line?.slice(line.indexOf("=") + 1).trim()

  if (!feed) throw new Error("script/local.md must define UPDATE_SITE_FEED.")

  return feed.endsWith("/") ? feed : `${feed}/`
}

// Removes what the build leaves behind, then proves the checkout is clean again.
async function cleanup() {
  await $`git checkout -- bun.lock`.cwd(root).quiet()

  await rm(join(root, "packages", "cli", ".bun-cache"), { recursive: true, force: true })

  const leftovers = (await readdir(desktop)).filter((name) => /^\.(publish|repair)-tmp-/.test(name))

  await Promise.all(leftovers.map((name) => rm(join(desktop, name), { recursive: true, force: true })))

  const dirty = (await $`git status --porcelain`.cwd(root).text()).trim()

  if (dirty) throw new Error(`Shipped, but the checkout is not clean:\n${dirty}`)
}
