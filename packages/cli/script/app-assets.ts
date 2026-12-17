import { $ } from "bun"
import path from "node:path"
import { promisify } from "node:util"
import { brotliCompress, constants } from "node:zlib"
import { AppArchive } from "../src/app-archive"
import { collectFiles } from "./files"

export async function buildAppArchive(channel: string, version: string, options?: { skipBuild?: boolean }) {
  if (options?.skipBuild) return AppArchive.encode([])
  const root = path.resolve(import.meta.dirname, "../../app")
  await $`bun run build`.cwd(root).env({
    ...process.env,
    OPENCODE_CHANNEL: channel,
    VITE_OPENCODE_SERVER_MODE: "origin",
    VITE_OPENCODE_VERSION: version,
  })
  return encodeAppDist(root, channel)
}

// Builds the phone relay bundle (base /blackbean/) the update site serves for the computer to pull.
// Its caller build-relay.ts prints a pure-JSON result on stdout that the release build parses, so the
// vite build log is captured and forwarded to stderr instead of inheriting into stdout.
export async function buildRelayBundle(version: string) {
  const root = path.resolve(import.meta.dirname, "../../app")
  const build = await $`bun run build`.cwd(root).env({
    ...process.env,
    VITE_OPENCODE_SERVER_MODE: "relay",
    VITE_OPENCODE_VERSION: version,
  }).nothrow().quiet()
  process.stderr.write(build.stdout)
  process.stderr.write(build.stderr)
  if (build.exitCode !== 0) throw new Error(`Web build failed with exit code ${build.exitCode}`)
  return { archive: await encodeAppDist(root, "latest"), dist: path.join(root, "dist") }
}

async function encodeAppDist(root: string, channel: string) {
  return AppArchive.encode(
    await Promise.all(
      (await collectFiles(path.join(root, "dist")))
        .map((key) => key.replaceAll(path.sep, "/"))
        .filter((key) => !key.endsWith(".map"))
        .toSorted()
        .map(async (key) => {
          const body = Buffer.from(await Bun.file(path.join(root, "dist", key)).arrayBuffer())
          // Independent entries let the server materialize only assets the browser requests.
          return [key, await compress(body, channel)] as const
        }),
    ),
  )
}

// The assets compress once per release, so they take brotli's best quality: about 11% smaller than quality 6 for the
// web UI. Each runs on the thread pool, which keeps the build to about a minute. Beta builds on every push and only
// bundles the CLI into the desktop app, so it keeps quality 6, which takes a few seconds.
function compress(body: Buffer, channel: string) {
  return promisify(brotliCompress)(body, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: channel === "beta" ? 6 : 11,
      [constants.BROTLI_PARAM_SIZE_HINT]: body.length,
    },
  })
}
