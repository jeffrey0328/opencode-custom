#!/usr/bin/env bun
// Moves the root package.json and every package.json under packages/, sdks/ and services/ to one version, the way
// AGENTS.md § Version bumps asks, then syncs bun.lock and reads every file back.
// Usage: bun script/bump-version.ts <x.y.z | patch | minor>
// Refuses when the current version is not shipped yet (a bump already waits for its ship) or is not digits only.
import { $ } from "bun"
import path from "path"

const root = path.resolve(import.meta.dir, "..")
const digits = /^\d+\.\d+\.\d+$/
const field = /^(\s*"version":\s*)"([^"]*)"/m

const target = process.argv[2]
if (!target) fail("Usage: bun script/bump-version.ts <x.y.z | patch | minor>")

const files = (await $`git ls-files -z`.cwd(root).text())
  .split("\0")
  .filter((file) => file === "package.json" || /^(packages|sdks|services)\/(.+\/)?package\.json$/.test(file))
  .map((file) => path.join(root, file))

const current = field.exec(await Bun.file(path.join(root, "package.json")).text())?.[2]
if (!current || !digits.test(current)) fail(`The root version ${current} must be digits only, like 2.4.5.`)
const next = nextVersion(current, target)

await requireShipped(current)

const texts = await Promise.all(files.map(async (file) => [file, await Bun.file(file).text()] as const))
const versioned = texts.filter(([, text]) => field.test(text))
const apart = versioned.filter(([, text]) => field.exec(text)?.[2] !== current)
if (apart.length)
  fail(
    `These package.json files are not at ${current}, so the lockstep is already broken; fix them first:\n` +
      apart.map(([file, text]) => `  ${path.relative(root, file)}  ${field.exec(text)?.[2]}`).join("\n"),
  )

// Replacing the one field keeps each file's formatting and line endings.
await Promise.all(versioned.map(([file, text]) => Bun.write(file, text.replace(field, `$1"${next}"`))))

// bun.lock records every workspace version; leaving it behind makes the next install rewrite it.
await $`bun install --lockfile-only`.cwd(root).quiet()

const wrong = (
  await Promise.all(versioned.map(async ([file]) => [file, field.exec(await Bun.file(file).text())?.[2]] as const))
).filter(([, version]) => version !== next)
if (wrong.length) fail(`Read-back failed for:\n${wrong.map(([file, version]) => `  ${path.relative(root, file)} ${version}`).join("\n")}`)

console.log(`${current} -> ${next} in ${versioned.length} package.json files; bun.lock synced.`)

function nextVersion(version: string, request: string) {
  const parts = version.split(".").map(Number)
  const wanted =
    request === "patch"
      ? `${parts[0]}.${parts[1]}.${parts[2] + 1}`
      : request === "minor"
        ? `${parts[0]}.${parts[1] + 1}.0`
        : request
  if (!digits.test(wanted)) return fail(`${request} is not x.y.z, patch or minor.`)
  const higher = wanted.split(".").map(Number)
  const difference = higher[0] - parts[0] || higher[1] - parts[1] || higher[2] - parts[2]
  if (difference <= 0) return fail(`${wanted} is not higher than ${version}.`)
  return wanted
}

// A shipped version is never reused and an unshipped bump is never repeated: the current version must be the latest
// release. Without the GitHub CLI there is nothing to compare, so the check is skipped with a warning.
async function requireShipped(version: string) {
  // The checkout also has an upstream remote, and gh would pick whichever it likes; the releases that count are origin's.
  const origin = (await $`git remote get-url origin`.cwd(root).text()).trim().match(/github\.com[:/](.+?)(?:\.git)?$/)?.[1]
  if (!origin) return console.warn("Could not read origin's GitHub repository; skipped the shipped check.")
  const listed = await $`gh release list --repo ${origin} --exclude-drafts --exclude-pre-releases --limit 1 --json tagName`
    .cwd(root)
    .quiet()
    .nothrow()
  if (listed.exitCode !== 0) return console.warn("Could not read the latest release with gh; skipped the shipped check.")
  const latest = (JSON.parse(listed.text()) as { tagName: string }[])[0]?.tagName.replace(/^v/, "")
  if (latest !== version)
    fail(`The version is ${version} but the latest release is ${latest}: it was bumped already and is waiting to ship.`)
}

function fail(message: string): never {
  console.error(message)
  process.exit(1)
}
